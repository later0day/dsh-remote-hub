/** Browser-local selection for the remote-project panel. */
const SELECTED_PROJECT_KEY = 'dsh-remote-hub:selected-project'

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Read the project most recently selected in this browser. */
export function readSelectedRemoteProjectId(storage?: StorageReader): string | null {
  try {
    const value = (storage ?? browserStorage())?.getItem(SELECTED_PROJECT_KEY)?.trim()
    return value || null
  } catch {
    return null
  }
}

/** Persist or clear the browser's current remote-project selection. */
export function writeSelectedRemoteProjectId(id: string | null, storage?: StorageWriter): void {
  try {
    const target = storage ?? browserStorage()
    if (id === null) target?.removeItem(SELECTED_PROJECT_KEY)
    else target?.setItem(SELECTED_PROJECT_KEY, id)
  } catch {
    // A blocked storage backend must not make the project picker unusable.
  }
}
