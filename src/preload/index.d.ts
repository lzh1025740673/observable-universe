import type { PaperProofAPI } from '../shared/contracts'

declare global { interface Window { paperProof: PaperProofAPI } }
export {}
