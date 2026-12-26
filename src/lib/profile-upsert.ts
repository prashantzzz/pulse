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
export async function upsertProfile(
  userId: string,
  profile: Partial<UserProfile> & { display_name?: string; avatar_url?: string },
): Promise<ProfileRow | null> {
  if (!isSupabaseConfigured || !userId) return null;

  try {
    const payload: Record<string, unknown> = { id: userId };
    const set = (column: string, value: unknown) => {
      if (value !== undefined) payload[column] = value;
    };

    if (profile.display_name !== undefined || profile.name !== undefined) {
      set('display_name', profile.display_name ?? profile.name ?? 'Athlete');
    }
    if (profile.avatarUrl !== undefined || profile.avatar_url !== undefined) {
      set('avatar_url', profile.avatarUrl ?? profile.avatar_url ?? null);
    }
    set('gender', profile.gender);
    set('goal', profile.goal);
    set('experience_level', profile.experience);
    set('training_frequency', profile.frequencyPerWeek);
    set('preferred_training_style', profile.style);
    set('training_age_months', profile.trainingAgeMonths);
    set('equipment', profile.equipment);
    set('onboarded', profile.onboarded);
    set('height_cm', profile.heightCm);
    set('weight_kg', profile.weightKg);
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
