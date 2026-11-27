import { Args, Command } from '@oclif/core'
import { formatBytes, parseStripeInfo, runLfs } from '../lib/lustre.js'

export default class Stripe extends Command {
  static override readonly description =
    'Explain a file or directory Lustre stripe layout'

  static override readonly args = {
    path: Args.string({ description: 'file or directory path', required: true }),
  }

  async run(): Promise<void> {
    const { args } = await this.parse(Stripe)
    try {
      const output = runLfs(['getstripe', '-v', args.path])
      const info = parseStripeInfo(output)
      if (!info) {
        throw new Error(`Could not recognize stripe information for ${args.path}.`)
      }

      this.log(`Stripe layout for ${args.path}`)
      if (info.count) this.log(`  Stripe count: ${info.count}`)
      if (info.sizeBytes !== undefined) {
        this.log(`  Stripe size: ${formatBytes(info.sizeBytes)}`)
      }
      if (info.pattern) this.log(`  Pattern: ${info.pattern}`)
      if (info.startingTarget) {
        this.log(`  Starting OST index: ${info.startingTarget}`)
      }
      if (info.targets.length > 0) {
        this.log('  OST placement:')
        for (const target of info.targets) this.log(`    ${target}`)
      }
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error))
    }
  }
}
