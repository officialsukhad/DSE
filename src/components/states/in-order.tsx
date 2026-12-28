const longestMilliseconds = 3000;

/** Stands where something may still arrive that says nothing until then. */
export const StillArriving = () => <span hidden data-loading="" />;

/**
 * For the element that holds the parts of a page. The parts load by themselves, so an early one would jump down when
 * the part above it arrives. While the page opens, whatever stands below a part that still loads is not shown yet.
 * This ends for good once all are there, or after three seconds, so that no slow part hides the others.
 */
export function showInOrder(holder: HTMLElement | null) {
  if (!holder) return;
  const isLoading = () => holder.querySelector("[data-loading]") !== null;
  if (!isLoading()) return;
  holder.dataset.arriving = "";
  const observer = new MutationObserver(() => {
    if (!isLoading()) end();
  });
  const timer = setTimeout(end, longestMilliseconds);
  function end() {
    delete holder!.dataset.arriving;
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(holder, { childList: true, subtree: true });
  return end;
}
