import { Command, Flags } from '@oclif/core'
import { getLustreMounts, selectMounts } from '../lib/lustre.js'

export default class Mounts extends Command {
  static override readonly description = 'List mounted Lustre filesystems'

  static override readonly flags = {
    mount: Flags.string({
      char: 'm',
      description: 'show only this mount point',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(Mounts)
    try {
      const mounts = selectMounts(getLustreMounts(), flags.mount)
      if (mounts.length === 0) {
        this.log('No mounted Lustre filesystems found.')
        return
      }

      for (const mount of mounts) {
        this.log(mount.mountPoint)
        this.log(`  Source: ${mount.source}`)
        if (mount.options) this.log(`  Options: ${mount.options}`)
      }
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error))
    }
  }
}
