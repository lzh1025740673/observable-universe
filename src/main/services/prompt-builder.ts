import type { PromptPreview, ResearchContext, StructuralNode } from '../../shared/contracts'
import type { MathSkill } from './math-skills'

export class PromptBuilder {
  build(skill: MathSkill, ctx: ResearchContext, question?: string): PromptPreview {
    if (skill.requiresSelection && !ctx.local.selection.trim()) throw new Error('SKILL_REQUIRES_SELECTION')
    const prompt = [
      section('ROLE', 'You are a careful mathematical research assistant. Work under explicit human control. Return one result and STOP.'),
      section('PAPER / REVISION', `Paper: ${ctx.paperId}\nWorkspace revision: ${ctx.workspaceRevision}\nTreat this revision as authoritative.`),
      section('GLOBAL MATHEMATICAL STATE', [
        `Goal: ${ctx.global.paperGoal}`,
        formatList('Assumptions', ctx.global.globalAssumptions.map((item) => `[${item.kind}] ${item.text}`)),
        formatList('Definitions', ctx.global.keyDefinitions.map(formatNode)),
        formatList('Symbols', ctx.global.relevantSymbols.map((item) => `${item.symbol}: ${item.definition}`)),
        formatList('Proof architecture', ctx.global.proofArchitecture)
      ].filter(Boolean).join('\n')),
      section('CURRENT STRUCTURAL POSITION', [
        ctx.structural.currentSection ? `Section: ${formatNode(ctx.structural.currentSection)}` : 'Section: unknown',
        ctx.structural.currentResult ? `Current result: ${formatNode(ctx.structural.currentResult)}` : 'Current result: none detected'
      ].join('\n')),
      section('UPSTREAM / DOWNSTREAM', `${formatList('Upstream', ctx.structural.upstreamDependencies.map(formatNode))}\n${formatList('Downstream', ctx.structural.downstreamDependencies.map(formatNode))}`),
      section('LOCAL PASSAGE', [
        `File: ${ctx.local.sourceFile}, lines ${ctx.local.startLine}-${ctx.local.endLine}`,
        ctx.local.textBefore ? `Before:\n${ctx.local.textBefore}` : '',
        `Selection:\n${ctx.local.selection}`,
        ctx.local.textAfter ? `After:\n${ctx.local.textAfter}` : ''
      ].filter(Boolean).join('\n')),
      section('RELEVANT DISCUSSION', ctx.conversation.relevantRecentMessages.length ? ctx.conversation.relevantRecentMessages.join('\n') : 'None.'),
      section('TASK', `${skill.name}: ${skill.description}`),
      section('USER QUESTION', question?.trim() || 'No additional question.'),
      section('OUTPUT REQUIREMENTS', skill.buildPrompt(ctx, question))
    ].join('\n\n')
    return { skill: metadata(skill), workspaceRevision: ctx.workspaceRevision, prompt, estimatedCharacters: prompt.length }
  }
}

function section(title: string, content: string): string { return `## ${title}\n${content}` }
function formatList(title: string, items: string[]): string { return `${title}: ${items.length ? items.join(' | ') : 'none'}` }
function formatNode(node: StructuralNode): string { return `${node.type} ${node.label ?? node.title} (${node.sourceFile}:${node.startLine}-${node.endLine})` }
function metadata(skill: MathSkill): PromptPreview['skill'] { return { id: skill.id, name: skill.name, description: skill.description, requiresSelection: skill.requiresSelection, outputType: skill.outputType } }
