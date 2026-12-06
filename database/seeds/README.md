# Seed data

There is no SQL seed script on purpose: demo accounts need hashed passwords and time-relative data, so seeding is done by the
API itself (`backend/src/NafaFlow.Infrastructure/Services/DemoSeeder.cs`). It is **off by default** and never runs in production
unless explicitly enabled.

```powershell
$env:NafaFlow__DemoSeedEnabled = 'true'
$env:NafaFlow__DemoSeed__OwnerEmail = 'owner@rose-demo.test'
$env:NafaFlow__DemoSeed__OwnerPassword = '<choose-a-test-password>'
$env:NafaFlow__DemoSeed__StaffEmail = 'staff@rose-demo.test'
$env:NafaFlow__DemoSeed__StaffPassword = '<choose-another-test-password>'
dotnet run --project backend/src/NafaFlow.API --urls http://localhost:5080
```

Rules:
- Passwords come only from environment variables. No credential is stored in the repository or in logs.
- The seeder is idempotent: if the demo business or the owner email already exists it does nothing.
- The staff login is optional; it is created only when a staff email and a valid staff password are supplied.
- Everything seeded is synthetic (Rose & Co Studio, customers A to D). Real customer data must never be loaded.
- Seeded appointment times are relative to "now" (tomorrow 14:00 PKT), so the recovery demo works on any day.

What it creates: one business, an owner (and optionally a staff user), the services "Hair Styling" (PKR 3000, 60 min) and
"Facial" (PKR 2500, 45 min), the staff members Ayesha and Sana, four customers, a booked appointment for customer A, and waitlist
entries for B (high), C (normal) and D (no contact consent).
