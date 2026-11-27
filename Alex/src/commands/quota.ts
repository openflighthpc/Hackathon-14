import { userInfo } from 'node:os'
import { Command, Flags } from '@oclif/core'
import { getLustreMounts, runLfs, selectMounts } from '../lib/lustre.js'

export default class Quota extends Command {
  static override readonly description =
    'Show Lustre quota usage for a user or group'

  static override readonly flags = {
    group: Flags.string({
      char: 'g',
      description: 'query this group instead of a user',
    }),
    mount: Flags.string({
      char: 'm',
      description: 'query only this mount point',
    }),
    user: Flags.string({
      char: 'u',
      description: 'query this user (defaults to the current user)',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(Quota)
    if (flags.group && flags.user) {
      this.error('Choose either --user or --group, not both.')
    }

    const kind = flags.group ? 'group' : 'user'
    const identity = flags.group ?? flags.user ?? userInfo().username
    try {
      const mounts = selectMounts(getLustreMounts(), flags.mount)
      if (mounts.length === 0) {
        this.log('No mounted Lustre filesystems found.')
        return
      }

      for (const mount of mounts) {
        const quotaFlag = kind === 'group' ? '-g' : '-u'
        const output = runLfs([
          'quota',
          '-h',
          quotaFlag,
          identity,
          mount.mountPoint,
        ]).trim()
        if (!output) {
          throw new Error(
            `No quota information returned for ${identity} on ${mount.mountPoint}.`,
          )
        }
        this.log(`\nQuota for ${kind} ${identity} on ${mount.mountPoint}`)
        for (const line of output.split(/\r?\n/)) this.log(line.trim())
      }
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error))
    }
  }
}
