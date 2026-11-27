import { Command } from '@oclif/core'
import { getStatusLines } from '../lib/lustre.js'

export default class Status extends Command {
  static override readonly description =
    'Show mounted Lustre filesystems and OST storage usage'

  async run(): Promise<void> {
    try {
      for (const line of getStatusLines()) this.log(line)
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error))
    }
  }
}
