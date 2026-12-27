import { SetMetadata } from '@nestjs/common';

export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';

// Ручка открыта и гостю, и вошедшему: в отличие от @Public() токен читается, и
// @CurrentUser() — пользователь или undefined.
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
