import type { AppDatabase } from "../db/client";
import {
  createBrandRepository,
  type StoredBrandProfile,
} from "./repository";
import {
  brandProfileInputSchema,
  type BrandProfileInput,
} from "./schema";

export type BrandProfile = BrandProfileInput & {
  id: string;
  createdAt: Date;
  updatedAt: Date;
};

function parseStoredProfile(profile: StoredBrandProfile): BrandProfile {
  return {
    ...brandProfileInputSchema.parse(profile),
    id: profile.id,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export function createBrandService(database: AppDatabase) {
  const repository = createBrandRepository(database);

  return {
    async getActive(): Promise<BrandProfile | null> {
      const profile = await repository.getActive();
      return profile ? parseStoredProfile(profile) : null;
    },

    async save(input: BrandProfileInput): Promise<BrandProfile> {
      const saved = await repository.upsert(brandProfileInputSchema.parse(input));
      return parseStoredProfile(saved);
    },
  };
}

export type BrandService = ReturnType<typeof createBrandService>;
