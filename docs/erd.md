# WorkTicket: ERD dan Diagram Status Tiket

Sumber kebenaran skema adalah `workticket_api/prisma/schema.prisma`. Diagram di bawah
dirender otomatis oleh GitHub. Untuk bahan slide, salin isi blok Mermaid ke
[mermaid.live](https://mermaid.live) lalu ekspor sebagai PNG atau SVG.

## ERD

Kolom `created_at` dan `updated_at` ada di hampir semua tabel dan tidak digambar agar diagram tetap terbaca.
Tabel `ticket_status_history` dan `sync_operations` hanya memiliki `created_at` karena datanya hanya ditambah.
Kolom `deleted_at` (soft delete) ada di `tickets`, `ticket_comments`, `attachments`, dan `notifications`.

```mermaid
erDiagram
    VENDORS |o--o{ USERS : "anggota vendor"
    VENDORS |o--o{ TICKETS : "mengerjakan"
    USERS ||--o{ TICKETS : "membuat"
    USERS |o--o{ TICKETS : "ditugaskan"
    USERS ||--o{ REFRESH_TOKENS : "memiliki"
    USERS ||--o{ DEVICE_TOKENS : "memiliki"
    USERS ||--o{ NOTIFICATIONS : "menerima"
    USERS ||--o{ SYNC_OPERATIONS : "mengirim"
    USERS ||--o{ TICKET_STATUS_HISTORY : "mengubah status"
    USERS ||--o{ TICKET_COMMENTS : "menulis"
    USERS ||--o{ ATTACHMENTS : "mengunggah"
    TICKETS ||--o{ TICKET_STATUS_HISTORY : "riwayat"
    TICKETS ||--o{ TICKET_COMMENTS : "komentar"
    TICKETS ||--o{ ATTACHMENTS : "lampiran"

    VENDORS {
        uuid id PK
        text name
        text contact_email
        text contact_phone
        text address
        boolean is_active
    }

    USERS {
        uuid id PK
        text email UK
        text password_hash
        text full_name
        text phone
        user_role role
        uuid vendor_id FK
        boolean is_active
        timestamptz last_login_at
    }

    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        text device_info
    }

    DEVICE_TOKENS {
        uuid id PK
        uuid user_id FK
        text fcm_token UK
        text platform
        timestamptz last_seen_at
    }

    TICKETS {
        uuid id PK
        text ticket_number UK
        text title
        text description
        text category
        ticket_priority priority
        ticket_status status
        text location_text
        timestamptz due_at
        uuid created_by FK
        uuid vendor_id FK
        uuid assigned_to FK
        int version
        timestamptz deleted_at
    }

    TICKET_STATUS_HISTORY {
        uuid id PK
        uuid ticket_id FK
        ticket_status from_status
        ticket_status to_status
        uuid changed_by FK
        text note
    }

    TICKET_COMMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid user_id FK
        text body
        timestamptz deleted_at
    }

    ATTACHMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid uploaded_by FK
        text file_key UK
        text file_name
        text mime_type
        int size_bytes
        attachment_kind kind
        timestamptz deleted_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        text type
        text title
        text body
        jsonb data
        timestamptz read_at
        timestamptz deleted_at
    }

    SYNC_OPERATIONS {
        uuid id PK
        uuid user_id FK
        text client_op_id
        text type
        text result
    }
```

Nilai enum: `user_role` = admin, vendor, technician. `ticket_status` = open, assigned, in_progress,
waiting_review, completed, rejected, cancelled. `ticket_priority` = low, medium, high, urgent.
`attachment_kind` = before, after, document.

## Diagram status tiket

```mermaid
stateDiagram-v2
    [*] --> open
    open --> assigned: vendor menugaskan teknisi
    assigned --> in_progress: teknisi mulai bekerja
    in_progress --> waiting_review: ajukan review (min. 1 foto after)
    waiting_review --> completed: admin menyetujui
    waiting_review --> rejected: admin menolak (catatan wajib)
    rejected --> in_progress: teknisi memperbaiki
    open --> cancelled: admin membatalkan
    assigned --> cancelled: admin membatalkan
    completed --> [*]
    cancelled --> [*]
```