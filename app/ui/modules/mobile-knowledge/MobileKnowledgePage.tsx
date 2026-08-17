import { MobileKnowledgeCockpitShell } from './cockpit/MobileKnowledgeCockpitShell';

// MKI-15X: thin route entry. The router keeps pointing at MobileKnowledgePage (no global router change); the
// section itself is the Operations Cockpit — five operation spaces, one mounted at a time, cockpit by default.

export function MobileKnowledgePage() {
  return <MobileKnowledgeCockpitShell />;
}
