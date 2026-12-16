import { readStoredText, removeStored, writeStoredTextOrThrow } from './storage'
import { reportStoreWrite } from './storageHealth'

/**
 * Where the sign-in is kept on the device (the Supabase session and its
 * refresh token). Same browser storage as everything else, with one difference:
 * a write refused because the device is full is never shrugged off.
 *
 * Why: Supabase rotates the refresh token on every refresh. If the new one
 * cannot be saved, the device keeps the old, already-used one, and the next
 * reload — a refresh, a frame switch — is refused by the server and signs the
 * person out. The same happens at sign-in when the session itself does not fit.
 *
 * So a refused write first asks for room (`setStorageFullHandler`, registered
 * by the data layer, which drops disposable caches) and tries once more. Only if
 * that also fails is the error passed on to Supabase, and the device is flagged
 * as full so the app can say so.
 */
let freeSpace: (() => number) | null = null

/** Registers what to run when the sign-in cannot be saved; returns how many entries it freed. */
export function setStorageFullHandler(handler: (() => number) | null): void {
  freeSpace = handler
}

export const authStorage = {
  getItem(key: string): string | null {
    return readStoredText(key)
  },
  setItem(key: string, value: string): void {
    try {
      writeStoredTextOrThrow(key, value)
      reportStoreWrite('sign-in', true)
      return
    } catch (firstError) {
      if (!freeSpace || freeSpace() === 0) {
        reportStoreWrite('sign-in', false)
        throw firstError
      }
    }
    try {
      writeStoredTextOrThrow(key, value)
      reportStoreWrite('sign-in', true)
    } catch (error) {
      reportStoreWrite('sign-in', false)
      throw error
    }
  },
  removeItem(key: string): void {
    removeStored(key)
  },
}
