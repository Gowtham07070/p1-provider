import { Directory, File, Paths } from 'expo-file-system';

/**
 * Files the partner picked (verification documents, portfolio photos) are copied into the app's cache by the pickers. Once Keystone
 * has stored a file the copy is no longer needed, and none should outlive the session: an ID or bank proof left in the cache stays on
 * the phone after sign-out and across account switches.
 */

/**
 * The folders the document picker and the photo picker (and the camera) copy into, where chat photos made ready for sending are saved,
 * and where chat documents and videos opened on the phone are downloaded.
 */
const PICKER_FOLDERS = ['DocumentPicker', 'ImagePicker', 'ImageManipulator', 'ChatFiles'];

/** Deletes one picked file's copy. Never throws: a copy that cannot be removed now is removed at sign-out. */
export function discardPickedFile(uri: string | null | undefined): void {
  if (!uri || !uri.startsWith('file://')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Not ours to delete, or already gone.
  }
}

/** Empties the pickers' folders. Called when the session ends. */
export function clearPickedFiles(): void {
  for (const name of PICKER_FOLDERS) {
    try {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    } catch {
      // Outside this app's sandbox (Expo Go) or already gone.
    }
  }
}
