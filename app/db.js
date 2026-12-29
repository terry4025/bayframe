// Each plan is a document. The revision check and the write run in one read-write
// transaction, so another tab cannot silently overwrite a warehouse checklist.
let db
export async function openStore() {
  db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('bayframe-plans', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('plans', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = request.onblocked = () => reject(new Error('이 브라우저에서 보관함을 열 수 없습니다.'))
  })
  db.onversionchange = () => {
    db.close()
    db = null
  }
}

export async function listPlans() {
  if (!db) return []
  return new Promise((resolve, reject) => {
    const r = db.transaction('plans').objectStore('plans').getAll()
    r.onsuccess = () => resolve(r.result.sort((a, b) => b.updated - a.updated))
    r.onerror = () => reject(r.error)
  })
}

export async function writePlan(plan, remove = false) {
  if (!db) throw Error('현재 브라우저에 저장할 수 없습니다.')
  return new Promise((resolve, reject) => {
    const tx = db.transaction('plans', 'readwrite')
    const store = tx.objectStore('plans')
    const prev = store.get(plan.id)
    let conflict = false
    prev.onsuccess = () => {
      if ((prev.result?.rev ?? 0) !== plan.rev - 1) {
        conflict = true
        tx.abort()
      } else if (remove) store.delete(plan.id)
      else store.put(plan)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () =>
      reject(Error(conflict ? '다른 탭의 변경 사항이 있어 저장을 중단했습니다.' : '저장 공간을 확인해 주세요.'))
  })
}
