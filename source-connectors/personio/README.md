# Personio

Source connector that reads employees from the [Personio v2 API](https://developer.personio.de/reference/auth).

## Configuration

| Key                      | Description                                  |
| ------------------------ | -------------------------------------------- |
| `PERSONIO_CLIENT_ID`     | Client id of the Personio API credential     |
| `PERSONIO_CLIENT_SECRET` | Client secret of the Personio API credential |

Give the credential read access to persons and employments only. The connector requests no specific scope, so the
token gets every scope of the credential.

## Identities

`employee` / `list` returns 25 people per call.

| Identity field                   | Personio source                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `identityId`                     | Person `id`                                                                     |
| `email`, `firstname`, `lastname` | Person                                                                          |
| `status`                         | Latest employment: `ONBOARDING` is `pending`, `ACTIVE` and `LEAVE` are `active` |
| `managerId`                      | Supervisor of the latest employment                                             |
| `metadata`                       | Preferred name, position, org unit ids, employment start and end date           |

Without an employment status, the person status is used. If both are unknown, the status is `pending`.

## Response checks

Every response is validated. The sync fails on an empty or unexpected response, so that nobody is treated as gone.
An email address that is not valid is left out.

## Host requirements

The Host must allow `{personId}` in an endpoint path to match one path segment.

Each page makes up to 27 requests: one token, one person list and one employment request per person.
