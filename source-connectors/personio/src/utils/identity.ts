import type { Employment, Person } from './schema.ts';

const STATUS_BY_PERSONIO_STATUS = {
    ONBOARDING: 'pending',
    ACTIVE: 'active',
    LEAVE: 'active',
    INACTIVE: 'inactive',
} as const;

// The employment status is finer than the person status, which counts onboarding as active.
// An unknown status maps to `pending`, so that nobody is activated or removed by a guess.
const toStatus = (person: Person, employment: Employment | undefined) => {
    const status = [employment?.status, person.status].find((value) => value && value !== 'UNSPECIFIED');

    return STATUS_BY_PERSONIO_STATUS[status as keyof typeof STATUS_BY_PERSONIO_STATUS] ?? 'pending';
};

// Org units without both values are left out.
const toOrgUnits = (employment: Employment | undefined) =>
    (employment?.org_units ?? []).flatMap(({ type, id }) => (type && id ? [{ type, id }] : []));

export const toIdentity = (person: Person, employment: Employment | undefined) => {
    const orgUnits = toOrgUnits(employment);
    const metadata = {
        ...(person.preferred_name && { preferredName: person.preferred_name }),
        ...(employment?.position?.title && { position: employment.position.title }),
        ...(orgUnits.length > 0 && { orgUnits }),
        ...(employment?.employment_start_date && { employmentStartDate: employment.employment_start_date }),
        ...(employment?.employment_end_date && { employmentEndDate: employment.employment_end_date }),
    };

    return {
        identityId: person.id,
        status: toStatus(person, employment),
        firstname: person.first_name ?? '',
        lastname: person.last_name ?? '',
        ...(person.email && { email: person.email }),
        ...(employment?.supervisor?.id && { managerId: employment.supervisor.id }),
        metadata,
    };
};
