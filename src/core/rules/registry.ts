import { CategoryPack } from './types';
import { obrasPack } from './packs/obras';
import { telecomPack } from './packs/telecom';

/** Category -> pack. A category with no pack runs the general rules only. */
export class PackRegistry {
  private readonly packs = new Map<string, CategoryPack>();

  constructor(packs: CategoryPack[] = []) {
    packs.forEach((p) => this.register(p));
  }

  register(pack: CategoryPack): void {
    if (this.packs.has(pack.category)) throw new Error(`pack already registered for ${pack.category}`);
    this.packs.set(pack.category, pack);
  }

  resolve(category: string): CategoryPack | null {
    return this.packs.get(category) ?? null;
  }

  categories(): string[] {
    return [...this.packs.keys()];
  }
}

/** Default registry. Adding a category = adding a pack file and listing it here; the engine is untouched. */
export const defaultRegistry = (): PackRegistry => new PackRegistry([telecomPack, obrasPack]);
