import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join, relative, sep } from "node:path"

const tailBytes = 64 * 1024
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null

// The native Stop hook can precede task_complete. Require a receipt after the
// final answer so an earlier response in the same turn cannot supply its total.
export const codexTurnUsage = (path, sessionID, turnID, child = false) => {
  if (typeof path !== "string" || !sessionID || !turnID ||
      !basename(path).startsWith("rollout-") || !basename(path).endsWith("-" + sessionID + ".jsonl")) return null
  let fd
  try {
    const sessions = realpathSync(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions"))
    const location = relative(sessions, realpathSync(path))
    if (location === ".." || location.startsWith(".." + sep)) return null
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = fstatSync(fd)
    if (!stat.isFile() || !stat.size) return null
    const size = Math.min(stat.size, tailBytes)
    const buffer = Buffer.allocUnsafe(size)
    if (readSync(fd, buffer, 0, size, stat.size - size) !== size || buffer[size - 1] !== 10) return null
    const lines = buffer.toString("utf8").trimEnd().split("\n")
    if (stat.size > size) lines.shift()
    let receipt
    let completedTurn
    for (let i = lines.length - 1; i >= 0; i--) {
      // Inspect native envelope types before parsing individual records. Tool
      // payloads, earlier messages and the rest of the session are never parsed.
      const line = lines[i]
      const header = line.slice(0, 256)
      if (!receipt && /"type":"event_msg","payload":\{"type":"token_count"/.test(header)) continue
      if (!receipt && /"type":"event_msg","payload":\{"type":"task_complete"/.test(header)) {
        completedTurn = JSON.parse(line).payload.turn_id
        if (!child && completedTurn !== turnID) return null
        continue
      }
      if (!receipt && /"type":"token_usage_record","payload":/.test(header)) {
        const payload = JSON.parse(line).payload
        if (payload.thread_id !== sessionID || (completedTurn && completedTurn !== payload.turn_id)) return null
        if (payload.turn_id !== turnID && !(child && payload.root_turn_id === turnID)) return null
        const usage = payload.turn_token_usage
        if (count(usage?.total_tokens) === null) return null
        if (child && payload.thread_token_usage?.total_tokens !== usage.total_tokens) return null
        receipt = { total: usage.total_tokens, input: count(usage.input_tokens), output: count(usage.output_tokens),
          cached: count(usage.cached_input_tokens) }
        continue
      }
      if (receipt && /"type":"response_item","payload":\{"type":"message"/.test(header)) {
        const message = JSON.parse(line).payload
        if (message.role === "assistant" && message.phase === "final_answer") return receipt
      }
      return null
    }
  } catch {
    // Missing, rotated or unsupported native evidence leaves the count unknown.
  } finally { if (fd !== undefined) closeSync(fd) }
  return null
}
