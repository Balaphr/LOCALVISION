export interface DroppedFileItem {
  file: File;
  relativePath: string; // e.g. "report.pdf" or "project/assets/video.mp4"
}

function readAllDirectoryEntries(reader: any): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const all: any[] = [];
    const readBatch = () => {
      reader.readEntries(
        (batch: any[]) => {
          if (!batch || batch.length === 0) resolve(all);
          else {
            all.push(...batch);
            readBatch();
          }
        },
        (err: any) => reject(err)
      );
    };
    readBatch();
  });
}

async function traverseEntry(entry: any, prefix = ''): Promise<DroppedFileItem[]> {
  if (!entry) return [];
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file: File) => {
          const rel = prefix ? `${prefix}/${file.name}` : file.name;
          resolve([{ file, relativePath: rel }]);
        },
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    const dirPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    try {
      const reader = entry.createReader();
      const children = await readAllDirectoryEntries(reader);
      const out: DroppedFileItem[] = [];
      for (const ch of children) {
        const sub = await traverseEntry(ch, dirPrefix);
        out.push(...sub);
      }
      return out;
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Extracts ALL dropped files AND nested folders from a DragEvent's DataTransfer
 * with ZERO file type, extension, or MIME restrictions.
 */
export async function extractDroppedItems(dataTransfer: DataTransfer): Promise<DroppedFileItem[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: any[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'file' && typeof (it as any).webkitGetAsEntry === 'function') {
        const entry = (it as any).webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }
    if (entries.length > 0) {
      const results: DroppedFileItem[] = [];
      for (const ent of entries) {
        const list = await traverseEntry(ent);
        results.push(...list);
      }
      if (results.length > 0) return results;
    }
  }

  // Fallback to flat FileList
  const out: DroppedFileItem[] = [];
  if (dataTransfer.files) {
    for (const file of Array.from(dataTransfer.files)) {
      const rel = (file as any).webkitRelativePath || file.name;
      out.push({ file, relativePath: rel });
    }
  }
  return out;
}

/**
 * Converts a regular <input type="file"> or <input webkitdirectory> FileList
 * into DroppedFileItem[] preserving folder structure with zero restrictions.
 */
export function filesFromInput(fileList: FileList | null): DroppedFileItem[] {
  if (!fileList) return [];
  return Array.from(fileList).map((file) => ({
    file,
    relativePath: (file as any).webkitRelativePath || file.name,
  }));
}

export function isFileDragEvent(e: React.DragEvent | DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  return Array.from(dt.types || []).includes('Files');
}
