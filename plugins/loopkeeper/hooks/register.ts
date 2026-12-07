// The only hooks module of loopkeeper. Each concern lives in its own file and is wired here with `on`.
// The order below is the order of the bands above the prompt and of the lines /lk status prints.

import type { On } from 'claude-code'

import { wireDecisions } from './decisions'
import { wireFiles } from './files'
import { wireGates } from './gates'
import { wireReview } from './review'
import { wireRouting } from './routing'
import { wireStage } from './stage'

export function register(on: On): void {
  wireStage(on)
  wireGates(on)
  wireFiles(on)
  wireRouting(on)
  wireReview(on)
  wireDecisions(on)
}
