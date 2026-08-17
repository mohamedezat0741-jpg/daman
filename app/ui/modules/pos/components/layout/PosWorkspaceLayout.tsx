import type { ReactNode } from 'react';

export function PosWorkspaceLayout({
  productWorkspace,
  cartWorkspace,
  controlRail
}: {
  productWorkspace: ReactNode;
  cartWorkspace: ReactNode;
  controlRail: ReactNode;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[430px_minmax(430px,1.12fr)_minmax(430px,1fr)]">
      {controlRail}
      {cartWorkspace}
      {productWorkspace}
    </div>
  );
}
