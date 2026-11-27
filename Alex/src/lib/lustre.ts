import { spawnSync } from 'node:child_process'

export interface LustreMount {
  source: string
  mountPoint: string
  options?: string
}

export interface OstCapacity {
  name: string
  totalBytes: number
  usedBytes: number
  availableBytes: number
  usePercent: string
}

export interface StripeInfo {
  count?: string
  sizeBytes?: number
  pattern?: string
  startingTarget?: string
  targets: string[]
}

function run(command: string, args: string[] = []): string {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error) {
    throw new Error(`Could not run "${command}": ${result.error.message}`)
  }

  if (result.status !== 0) {
    const detail = result.stderr.trim()
    throw new Error(
      `"${command} ${args.join(' ')}" failed${detail ? `: ${detail}` : '.'}`,
    )
  }

  return result.stdout
}

export function runLfs(args: string[]): string {
  return run('lfs', args)
}

export function parseLustreMounts(output: string): LustreMount[] {
  const mounts: LustreMount[] = []
  for (const line of output.split(/\r?\n/)) {
    const linux = line.match(/^(.+?) on (.+?) type lustre(?:\s+\((.*)\))?$/i)
    if (linux) {
      mounts.push({
        source: linux[1],
        mountPoint: linux[2],
        ...(linux[3] ? { options: linux[3] } : {}),
      })
      continue
    }

    const mac = new RegExp(/^(.+?) on (.+?) \(([^)]*)\)$/).exec(line)
    if (mac?.[3].split(',').some((type) => type.trim().toLowerCase() === 'lustre')) {
      mounts.push({
        source: mac[1],
        mountPoint: mac[2],
        options: mac[3]
          .split(',')
          .map((option) => option.trim())
          .filter((option) => option.toLowerCase() !== 'lustre')
          .join(', '),
      })
    }
  }
  return mounts
}

function parseBytes(value: string): number | undefined {
  const match = new RegExp(/^(\d+(?:\.\d+)?)([KMGTPE]?)(?:i?B)?$/i).exec(value)
  if (!match) return undefined

  const units = ['', 'K', 'M', 'G', 'T', 'P', 'E']
  const power = units.indexOf(match[2].toUpperCase())
  if (power < 0) return undefined
  return Number(match[1]) * 1024 ** power
}

export function parseOstCapacity(output: string): OstCapacity[] {
  const targets: OstCapacity[] = []
  for (const line of output.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/)
    if (fields.length < 6 || !/\bOST\d+/i.test(fields[0])) continue

    const [totalBytes, usedBytes, availableBytes] = fields
      .slice(1, 4)
      .map(parseBytes)
    if (
      totalBytes === undefined ||
      usedBytes === undefined ||
      availableBytes === undefined ||
      !/^\d+(?:\.\d+)?%$/.test(fields[4])
    ) {
      continue
    }

    targets.push({
      name: fields[0].split(':').at(-1) ?? fields[0],
      totalBytes,
      usedBytes,
      availableBytes,
      usePercent: fields[4],
    })
  }
  return targets
}

export function getLustreMounts(): LustreMount[] {
  return parseLustreMounts(run('mount'))
}

export function selectMounts(
  mounts: LustreMount[],
  mountPoint?: string,
): LustreMount[] {
  if (!mountPoint) return mounts
  const selected = mounts.filter((mount) => mount.mountPoint === mountPoint)
  if (selected.length === 0) {
    throw new Error(`No Lustre filesystem is mounted at ${mountPoint}.`)
  }
  return selected
}

export function getOstCapacity(mountPoint: string): OstCapacity[] {
  const output = runLfs(['df', '-h', mountPoint])
  const targets = parseOstCapacity(output)
  if (targets.length === 0) {
    throw new Error(
      `No OST capacity rows found for ${mountPoint}; "lfs df -h" output was not recognised.`,
    )
  }
  return targets
}

export function parseStripeInfo(output: string): StripeInfo | undefined {
  const value = (key: string) =>
    new RegExp(new RegExp(String.raw`^\s*${key}:\s*(.*?)\s*$`, 'mi')).exec(output)?.[1]
  const count = value('lmm_stripe_count')
  const size = value('lmm_stripe_size')
  const sizeBytes = size ? parseBytes(size) : undefined
  const pattern = value('lmm_pattern')
  const startingTarget = value('lmm_stripe_offset')
  const lines = output.split(/\r?\n/)
  const tableIndex = lines.findIndex((line) => /^\s*obdidx\b/i.test(line))
  const targets =
    tableIndex < 0
      ? []
      : lines
          .slice(tableIndex + 1)
          .map((line) => line.trim().split(/\s+/))
          .filter((fields) => /^\d+$/.test(fields[0] ?? ''))
          .map((fields) =>
            fields[1]
              ? `OST index ${fields[0]} (object ${fields[1]})`
              : `OST index ${fields[0]}`,
          )

  if (!count && !size && !pattern && !startingTarget && targets.length === 0) {
    return undefined
  }
  return { count, sizeBytes, pattern, startingTarget, targets }
}

export function getStatusLines(): string[] {
  const mounts = getLustreMounts()
  if (mounts.length === 0) return ['No mounted Lustre filesystems found.']

  const lines = ['Lustre filesystem status', '========================']
  for (const mount of mounts) {
    const targets = getOstCapacity(mount.mountPoint)
    const total = targets.reduce((sum, target) => sum + target.totalBytes, 0)
    const used = targets.reduce((sum, target) => sum + target.usedBytes, 0)
    const available = targets.reduce(
      (sum, target) => sum + target.availableBytes,
      0,
    )
    const usePercent =
      total === 0 ? 'n/a' : `${((used / total) * 100).toFixed(1)}%`

    lines.push(
      '',
      mount.mountPoint,
      `  Source: ${mount.source}`,
      `  Data storage: ${formatBytes(used)} used of ${formatBytes(total)} (${usePercent}); ${formatBytes(available)} available`,
      `  OST targets: ${targets.length}`,
    )
    for (const target of targets) {
      lines.push(
        `    ${target.name}: ${formatBytes(target.usedBytes)} used / ${formatBytes(target.totalBytes)} (${target.usePercent})`,
      )
    }
  }
  return lines
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']
  let value = bytes
  let unitIndex = -1
  do {
    value /= 1024
    unitIndex += 1
  } while (value >= 1024 && unitIndex < units.length - 1)

  return `${value.toFixed(2)} ${units[unitIndex]}`
}
