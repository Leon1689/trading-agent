import {
  PersonalCapabilityConfigurationSchema,
  PersonalCapabilitiesSchema,
} from '../../contracts/src/personal-capabilities.ts';
import type {
  PersonalCapabilityConfiguration,
  PersonalCapabilities,
} from '../../contracts/src/personal-capabilities.ts';

/** A read-only configuration projection. It performs no provider probes and carries no credentials. */
export function personalCapabilities(input: PersonalCapabilityConfiguration): PersonalCapabilities {
  const config = PersonalCapabilityConfigurationSchema.parse(input);
  return PersonalCapabilitiesSchema.parse({
    ...config,
    edition: 'PERSONAL',
    paywall: false,
    billingManagedHere: false,
    externalConnectionsVerified: false,
    humanConfirmationRequired: true,
    liveAllowed: false,
  });
}
