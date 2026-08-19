import { diff3Merge } from 'node-diff3'
import type { ApplyPatchResult } from '../../shared/contracts'
import { PaperStore, hashText } from './storage'

export class PatchApplier {
  constructor(private readonly store: PaperStore) {}

  async apply(patchId: string, revisedText?: string, partial = false, reason: 'manual_save' | 'confirmed_candidate' | 'merge' = 'confirmed_candidate', taskId?: string): Promise<ApplyPatchResult> {
    const patch = this.store.getPatch(patchId); if (patch.status !== 'proposed' && patch.status !== 'conflicted') throw new Error('Patch is no longer pending')
    const selection = await this.store.getSelection(patch.selectionId); const current = await this.store.readFile(patch.paperId, patch.sourceFile)
    const chosen = revisedText ?? patch.afterText; const proposedFull = replaceRange(selection.fullSnapshot, selection, chosen)
    let mergedText = proposedFull; const conflicts: ApplyPatchResult['conflicts'] = []
    if (hashText(selection.fullSnapshot) !== current.hash) {
      const result = diff3Merge(proposedFull.split('\n'), selection.fullSnapshot.split('\n'), current.content.split('\n'), { excludeFalseConflicts: true })
      const merged: string[] = []
      for (const part of result) {
        if ('ok' in part) merged.push(...part.ok)
        else { const conflict = part.conflict; conflicts.push({ base: conflict.o.join('\n'), current: conflict.b.join('\n'), proposed: conflict.a.join('\n') }) }
      }
      if (conflicts.length) { const conflicted = await this.store.updatePatch(patchId, 'conflicted', chosen); return { patch: conflicted, conflicts } }
      mergedText = merged.join('\n')
    }
    await this.store.saveSnapshot(patch.paperId, patch.sourceFile, current.content, `before-patch:${patchId}`)
    await this.store.writeFile(patch.paperId, patch.sourceFile, mergedText, conflicts.length ? 'merge' : reason, taskId)
    const applied = await this.store.updatePatch(patchId, partial || chosen !== patch.afterText ? 'partially_accepted' : 'accepted', chosen)
    return { patch: applied, mergedText, conflicts: [] }
  }
}

export function replaceRange(content: string, selection: { startLine: number; endLine: number; startColumn: number; endColumn: number }, replacement: string): string {
  const lines = content.split('\n'); const beforeLine = lines[selection.startLine - 1] ?? ''; const afterLine = lines[selection.endLine - 1] ?? ''
  const prefix = beforeLine.slice(0, selection.startColumn - 1); const suffix = afterLine.slice(selection.endColumn - 1)
  const replacementLines = `${prefix}${replacement}${suffix}`.split('\n')
  lines.splice(selection.startLine - 1, selection.endLine - selection.startLine + 1, ...replacementLines)
  return lines.join('\n')
}
