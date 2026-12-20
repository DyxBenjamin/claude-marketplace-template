import { expect, test } from 'claude-code/testing'

// /tally typed by the user in the prompt composer of a fullscreen terminal
const tally = {
  command: 'tally',
  args: '',
  origin: { kind: 'composer' as const },
  presentation: { isFullscreen: true, columns: 120 },
}

test('/tally reports the tool calls the mod has seen', async ($, on) => {
  // Answer each tool call in Claude Code's place, so no tool runs
  on('tool.call', () => ({ result: 'ok' }))

  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.tool.call({ tool: 'Read', file_path: 'README.md' })

  const answer = await $.command.run(tally)
  expect(answer.text).toBe('Claude has made 2 tool calls since this mod loaded')
})

test('/tally starts at zero', async ($) => {
  const answer = await $.command.run(tally)
  expect(answer.text).toBe('Claude has made 0 tool calls since this mod loaded')
})
