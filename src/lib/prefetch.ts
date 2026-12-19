let projectDetailPrefetched = false;

export function prefetchProjectDetail(): void {
  if (projectDetailPrefetched) return;
  projectDetailPrefetched = true;
  void import("@/pages/ProjectDetailPage").catch(() => {
    projectDetailPrefetched = false;
  });
}
