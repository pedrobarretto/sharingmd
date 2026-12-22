import fs from 'node:fs'
import { uptime } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

// CLI, web, the Mac app and each stdio session run as separate processes. A lock is a file
// that only one of them can create. It names its owner, so a lock left behind by a process
// that was killed does not block the library until someone deletes the file by hand.
// A pid means nothing outside its namespace, and containers can share this folder.
const namespace = (() => {
  try {
    return fs.readlinkSync('/proc/self/ns/pid')
  } catch {
    return ''
  }
})()
const owner = namespace ? process.pid + ' ' + namespace : String(process.pid)

function create(file) {
  try {
    fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600 })
    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    return false
  }
}

function abandoned(file) {
  let info, content
  try {
    info = fs.lstatSync(file)
    content = fs.readFileSync(file, 'utf8')
  } catch {
    return false // Released meanwhile. The next attempt can create it.
  }
  const [pid, place = ''] = content.split(' ')
  // Older versions left some locks empty. With no owner to check, only the age is evidence.
  if (!/^[1-9]\d{0,9}$/.test(pid) || place !== namespace) return Date.now() - info.mtimeMs > 600000
  // The computer restarted since, so this pid may belong to an unrelated process.
  if (info.mtimeMs < Date.now() - uptime() * 1000 - 60000) return true
  try {
    process.kill(Number(pid), 0)
    return false
  } catch (error) {
    return error.code === 'ESRCH'
  }
}

// Check again while holding a second lock. Otherwise two processes that saw the same
// abandoned file could each delete the other's new lock.
function discard(file) {
  if (!abandoned(file)) return false
  const guard = file + '.recover'
  if (!create(guard)) {
    if (abandoned(guard)) fs.rmSync(guard, { force: true })
    return false
  }
  try {
    if (!abandoned(file)) return false
    fs.rmSync(file, { force: true })
    return true
  } finally {
    fs.rmSync(guard, { force: true })
  }
}

// The action learns whether another process held the lock first.
export async function exclusive(file, action, { wait, busy }) {
  const deadline = performance.now() + wait
  let waited = false
  while (!create(file) && !(discard(file) && create(file))) {
    if (performance.now() >= deadline) throw Error(busy)
    waited = true
    await delay(50)
  }
  try {
    return await action(waited)
  } finally {
    fs.rmSync(file, { force: true })
  }
}
