import { Command, Flags } from '@oclif/core'
import { getStatusLines } from '../lib/lustre.js'

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

export default class Watch extends Command {
  static override readonly description = 'Refresh Lustre status periodically'

  static override readonly flags = {
    interval: Flags.integer({
      char: 'n',
      default: 5,
      min: 1,
      description: 'refresh interval in seconds',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(Watch)
    while (true) {
      try {
        if (process.stdout.isTTY) process.stdout.write('\u001B[2J\u001B[H')
        else this.log('\n--- Lustre status refresh ---')
        for (const line of getStatusLines()) this.log(line)
      } catch (error) {
        this.error(error instanceof Error ? error.message : String(error))
      }
      await delay(flags.interval * 1000)
    }
  }
}
