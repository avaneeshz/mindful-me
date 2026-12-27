import { useSyncExternalStore } from 'react'
import { getNotice, subscribeNotice, type ActionNotice } from './actionNotice'

/** The latest copy / paste / move message, live. */
export function useActionNotice(): ActionNotice | null {
  return useSyncExternalStore(subscribeNotice, getNotice, () => null)
}
