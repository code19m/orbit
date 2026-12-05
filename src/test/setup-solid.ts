// Shared setup for unit and component tests: every test fails on Solid's dev findings, a read
// that cannot update and an effect that feeds a value back or passes it on one update late
// (strict-reads.ts). Solid finds these only in its dev build, which Vitest runs.
import { failOnEffectFeedback, failOnStrictReads } from './strict-reads';

failOnEffectFeedback();
failOnStrictReads();
