const recordRun = async ($: Engine, verb: string, args: string[]): Promise<any> => {
  const ran = await $.exec(['record', verb, ...args]).catch(() => undefined)
  return ran?.exitCode === 0 ? JSON.parse(ran.stdout) : undefined
}

const closeRecordedUnder = async ($: Engine, agentIds: readonly string[]): Promise<number> => {
  const listed = await recordRun($, 'list', [])
  if (!Array.isArray(listed?.records)) return 0
  let marked = 0
  for (const key of closedUnder(new Set(agentIds), listed.records)) {
    if ((await recordRun($, 'done', ['--key', key, '--reason', 'Closed by the user.'])) !== undefined) marked += 1
  }
  return marked
}
