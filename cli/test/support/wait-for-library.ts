import type { LibraryController } from "../../src/features/library/library-state";

export async function waitForLibrary(controller: LibraryController): Promise<void> {
  if (!controller.snapshot.loading) return;

  await new Promise<void>((resolve) => {
    const unsubscribe = controller.subscribe(() => {
      if (controller.snapshot.loading) return;
      unsubscribe();
      resolve();
    });
  });
}
