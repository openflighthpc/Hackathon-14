import { Command, Flags } from '@oclif/core'
import {
  formatBytes,
  getLustreMounts,
  getOstCapacity,
  selectMounts,
} from '../lib/lustre.js'

export default class Targets extends Command {
  static override readonly description = 'Show Lustre OST capacity by target'

  static override readonly flags = {
    mount: Flags.string({
      char: 'm',
      description: 'show targets for this mount point only',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(Targets)
    try {
      const mounts = selectMounts(getLustreMounts(), flags.mount)
      if (mounts.length === 0) {
        this.log('No mounted Lustre filesystems found.')
        return
      }

      for (const mount of mounts) {
        this.log(`\n${mount.mountPoint}`)
        this.log('Target     Used       Total      Available  Use')
        for (const target of getOstCapacity(mount.mountPoint)) {
          this.log(
            `${target.name.padEnd(10)} ${formatBytes(target.usedBytes).padEnd(10)} ${formatBytes(target.totalBytes).padEnd(10)} ${formatBytes(target.availableBytes).padEnd(10)} ${target.usePercent}`,
          )
        }
      }
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error))
    }
  }
}
