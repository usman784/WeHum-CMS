# Add member (website buyers)

Owners and admins can create a ready-to-use **email + password account** for someone who bought on the website, with optional **monthly or yearly premium**.

## Where

Users page → **Add member** (top right). The button shows only for roles that have the `users.gift` action (owner, admin).

## The dialog

| Field | Notes |
|---|---|
| Email | required, valid address |
| Password | required, at least 8 characters. Share it with the person; they can change it in the app |
| First name, Last name | optional |
| Premium | None, Monthly (31 days) or Yearly (366 days). Default: Yearly |

**Create account** is disabled until the email looks valid and the password has 8 or more characters. On success a toast says "Account created" and shows the premium end date (or "No premium granted"); the list refreshes. If the email is already used the toast shows the server's message (`409`).

## How it works

- Code: `src/features/users/Page.tsx` (`CreateMemberDialog`), `src/features/users/api.ts` (`usersApi.createMember`).
- Calls `POST /v1/admin/users` (see the backend repo, `docs/ADD_MEMBER.md`).
- Tests: `src/features/users/users.test.tsx`, mock handler in `src/mocks/audience.ts`.
- Needs the backend with the `createMember` route deployed; against an older backend the request fails with `404`.

## Notes

- Premium given here is promotional (not a store purchase) and ends on the date shown.
- The password is never logged or shown again after the account is created.
