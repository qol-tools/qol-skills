const recordRun = async ($: Engine, verb: string, args: string[]): Promise<any> => {
  const ran = await $.exec(['record', verb, ...args]).catch(() => undefined)
  return ran?.exitCode === 0 ? JSON.parse(ran.stdout) : undefined
}

const closeRecordedUnder = async ($: Engine, agentIds: readonly string[]): Promise<number> => {
  const listed = await recordRun($, 'list', [])
  if (!Array.isArray(listed?.records)) return 0
  const found = closedUnder(new Set(agentIds), listed.records)
  for (const key of found) await recordRun($, 'done', ['--key', key, '--reason', 'Closed by the user.'])
  return found.length
}
