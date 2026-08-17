export async function fetchPosContext() {
  const result = await window.daman.getPosContext();
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export async function fetchPosBootstrap() {
  const result = await window.daman.getPosBootstrap();
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
