import type { Database } from './database.types';
import { isSupabaseConfigured, supabase } from './supabase';
import type { UserProfile } from '../types';

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];

/**
 * Idempotently create or update user profile row.
 *
 * Builds the payload from only the fields that were supplied. Partial updates
 * (e.g. changing the weight unit in Settings) must not reset the rest of the
 * cloud profile back to defaults. PostgREST's upsert only updates the columns
 * present in the payload.
 */
function clampNumber(value: number | undefined, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

function cleanTextList(value: string[] | undefined, maxItems: number, maxLen: number): string[] | undefined {
  if (!Array.isArray(value)) return value;
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, maxLen))
    .slice(0, maxItems);
}

export async function upsertProfile(
  userId: string,
  profile: Partial<UserProfile> & { display_name?: string; avatar_url?: string | null },
): Promise<ProfileRow | null> {
  if (!isSupabaseConfigured || !userId) return null;

  try {
    const payload: Record<string, unknown> = { id: userId };
    const set = (column: string, value: unknown) => {
      if (value !== undefined) payload[column] = value;
    };

    if (profile.display_name !== undefined || profile.name !== undefined) {
      const rawName = String(profile.display_name ?? profile.name ?? '').trim().slice(0, 50);
      set('display_name', rawName || 'Athlete');
    }
    if (profile.avatarUrl !== undefined || profile.avatar_url !== undefined) {
      const rawAvatar = profile.avatarUrl ?? profile.avatar_url ?? null;
      if (rawAvatar === null || rawAvatar === '') {
        set('avatar_url', null);
      } else if (typeof rawAvatar === 'string' && /^https?:\/\//i.test(rawAvatar)) {
        set('avatar_url', rawAvatar.slice(0, 2048));
      }
    }
    set('gender', profile.gender);
    set('goal', cleanTextList(profile.goal, 20, 80));
    set('experience_level', profile.experience);
    set('training_frequency', clampNumber(profile.frequencyPerWeek, 0, 14));
    set('preferred_training_style', cleanTextList(profile.style, 20, 80));
    set('training_age_months', clampNumber(profile.trainingAgeMonths, 0, 600));
    set('equipment', cleanTextList(profile.equipment, 30, 80));
    set('onboarded', profile.onboarded);
    set('height_cm', clampNumber(profile.heightCm, 50, 260));
    set('weight_kg', clampNumber(profile.weightKg, 0.1, 500));
    set('weight_unit', profile.weightUnit);

    const { data, error } = await supabase
      .from('profiles')
      .upsert(payload as never)
      .select('*')
      .maybeSingle();

    if (error) {
      console.warn('Failed to upsert user profile:', error.message);
      return null;
    }
    return data;
  } catch (err) {
    console.warn('Network error while upserting profile:', err);
    return null;
  }
}
