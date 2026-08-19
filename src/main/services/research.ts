import type { PromptPreview, ResearchContext, ResearchConversation, ResearchMessage } from '../../shared/contracts'
import { GlobalPaperStateService } from './global-paper-state'
import { getMathSkill, listMathSkillMetadata } from './math-skills'
import { PromptBuilder } from './prompt-builder'
import { ResearchContextBuilder } from './research-context'
import { PaperStore } from './storage'

export class ResearchService {
  readonly globalState: GlobalPaperStateService
  readonly contexts: ResearchContextBuilder
  readonly prompts = new PromptBuilder()

  constructor(private readonly store: PaperStore) {
    this.globalState = new GlobalPaperStateService(store)
    this.contexts = new ResearchContextBuilder(store, this.globalState)
  }

  listSkills() { return listMathSkillMetadata() }
  async buildContext(input: { selectionId: string; conversationId?: string; scope?: ResearchContext['scope'] }): Promise<ResearchContext> { return this.contexts.build(input) }
  async previewPrompt(input: { selectionId: string; skillId: string; question?: string; conversationId?: string; scope?: ResearchContext['scope'] }): Promise<PromptPreview> {
    const context = await this.contexts.build(input)
    return this.prompts.build(getMathSkill(input.skillId), context, input.question)
  }
  listConversations(paperId?: string): ResearchConversation[] { return this.store.listResearchConversations(paperId) }
  createConversation(input: { workspaceId: string; paperId?: string; title: string; codexThreadId?: string }): Promise<ResearchConversation> { return this.store.createResearchConversation(input) }
  addMessage(input: Omit<ResearchMessage, 'id' | 'createdAt'>): Promise<ResearchMessage> { return this.store.addResearchMessage(input) }
}
