import type { MathSkillMetadata, ResearchContext } from '../../shared/contracts'

export interface MathSkill extends MathSkillMetadata {
  buildPrompt(ctx: ResearchContext, question?: string): string
}

type SkillSpec = MathSkillMetadata & { instructions: string }

const SPECS: SkillSpec[] = [
  { id: 'general-chat', name: 'General Chat', description: 'Discuss the selected mathematical passage without changing the paper.', requiresSelection: false, outputType: 'analysis', instructions: 'Answer the user question using the supplied mathematical context. Separate established facts from suggestions.' },
  { id: 'explain', name: 'Explain', description: 'Explain the claim, assumptions, logical role and intuition.', requiresSelection: true, outputType: 'analysis', instructions: 'Explain the claim, assumptions, logical steps, intuition, and any missing information. Do not rewrite the source.' },
  { id: 'extract-assumptions', name: 'Extract Assumptions', description: 'Classify explicit and implicit mathematical assumptions.', requiresSelection: true, outputType: 'analysis', instructions: 'List explicit and implicit assumptions. Classify regularity, boundary, parameter, positivity, compactness, and integrability assumptions separately.' },
  { id: 'immediate-conclusions', name: 'Immediate Conclusions', description: 'Derive only direct consequences of the passage.', requiresSelection: true, outputType: 'analysis', instructions: 'Give only immediate conclusions justified by the supplied hypotheses. Do not continue into a full proof.' },
  { id: 'toy-example', name: 'Toy Example', description: 'Construct a simpler example preserving the relevant structure.', requiresSelection: true, outputType: 'analysis', instructions: 'Construct a toy example. State the preserved structure, simplifications, what it demonstrates, and what it does not prove.' },
  { id: 'counterexample-test', name: 'Counterexample Test', description: 'Test a claim against valid counterexample candidates.', requiresSelection: true, outputType: 'analysis', instructions: 'Search for a counterexample and verify every candidate against all hypotheses before reporting it. If none is established, say so.' },
  { id: 'decompose-proof', name: 'Decompose Proof', description: 'Break a proof goal into user-controlled subgoals.', requiresSelection: true, outputType: 'analysis', instructions: 'Return the goal, Plan A/B/C where useful, subgoals, dependencies, and the main obstruction. Do not execute the plans automatically.' },
  { id: 'try-proof', name: 'Try Proof', description: 'Attempt the current proof goal once and stop.', requiresSelection: true, outputType: 'analysis', instructions: 'Attempt the current proof goal once. Make dependencies explicit, identify any unproved step, and stop after this proof attempt.' },
  { id: 'identify-gaps', name: 'Identify Gaps', description: 'Locate and classify proof gaps.', requiresSelection: true, outputType: 'analysis', instructions: 'Classify issues as fatal gap, missing justification, missing hypothesis, invalid theorem use, unclear step, or minor omission. Report impact without editing LaTeX.' },
  { id: 'verify-proof', name: 'Verify Proof', description: 'Perform an AI proof review, not formal verification.', requiresSelection: true, outputType: 'analysis', instructions: 'Perform an AI Proof Review, not formal verification. Return verdict (likely correct, incomplete, likely incorrect, or unable to determine), critical issues, step-by-step review, missing assumptions, suggested repairs, and global impact.' }
  , { id: 'rewrite-latex', name: 'Rewrite LaTeX', description: 'Produce one replacement candidate while preserving notation and meaning.', requiresSelection: true, outputType: 'candidate', instructions: 'Return only a complete LaTeX replacement for the selected passage. Preserve notation, labels, citations, and mathematical meaning.' }
  , { id: 'repair-proof-gap', name: 'Repair Proof Gap', description: 'Produce a minimal candidate that repairs an identified proof gap.', requiresSelection: true, outputType: 'candidate', instructions: 'Return only a complete replacement LaTeX passage that minimally repairs the stated gap. Do not silently add unsupported hypotheses.' }
  , { id: 'strengthen-clarity', name: 'Strengthen Clarity', description: 'Improve mathematical precision and exposition as a candidate.', requiresSelection: true, outputType: 'candidate', instructions: 'Return only a complete replacement LaTeX passage with clearer logical transitions and explicit justifications, without changing the theorem.' }
  , { id: 'normalize-notation', name: 'Normalize Notation', description: 'Align notation with the global symbol table.', requiresSelection: true, outputType: 'candidate', instructions: 'Return only a complete replacement LaTeX passage using the supplied global notation consistently. Preserve labels and references.' }
]

export const MATH_SKILLS: MathSkill[] = SPECS.map((spec) => ({
  id: spec.id,
  name: spec.name,
  description: spec.description,
  requiresSelection: spec.requiresSelection,
  outputType: spec.outputType,
  buildPrompt: (ctx, question) => [
    spec.instructions,
    question?.trim() ? `User question: ${question.trim()}` : '',
    `Work only at workspace revision ${ctx.workspaceRevision}.`,
    spec.outputType === 'candidate'
      ? 'Produce exactly one candidate and stop. Do not modify source files, compile, or initiate another skill; the user must confirm replacement locally.'
      : 'Do not modify source files, create a Candidate, compile, or initiate another skill. Suggest a next skill only as an optional user action.'
  ].filter(Boolean).join('\n')
}))

export function getMathSkill(id: string): MathSkill {
  const skill = MATH_SKILLS.find((candidate) => candidate.id === id)
  if (!skill) throw new Error(`Unknown math skill: ${id}`)
  return skill
}

export function listMathSkillMetadata(): MathSkillMetadata[] {
  return MATH_SKILLS.map(({ buildPrompt: _buildPrompt, ...metadata }) => metadata)
}
