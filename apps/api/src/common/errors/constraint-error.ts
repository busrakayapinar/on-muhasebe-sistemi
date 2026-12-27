import type { AppException } from './app.exception';

/**
 * Beklenen veritabanı kısıtı ihlalini kullanıcı hatasına çevirir; diğer hatalar olduğu gibi
 * geçer. Drizzle, PostgreSQL hatasını `cause` içinde taşır.
 */
export async function onConstraint<T>(
  run: PromiseLike<T>,
  matches: (constraint: string, code: string | undefined) => boolean,
  exception: () => AppException,
): Promise<T> {
  try {
    return await run;
  } catch (error) {
    const cause = (error as { cause?: { constraint?: string; code?: string } }).cause;
    if (cause?.constraint && matches(cause.constraint, cause.code)) throw exception();
    throw error;
  }
}
