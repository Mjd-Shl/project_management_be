# Database ER Diagram

This diagram is generated from the uploaded `schema.prisma` file. It includes the models, scalar fields, primary/unique keys, and relations represented by Prisma relation fields.

> Notes:
> - `PK` = primary key; `UK` = unique key.
> - Relationship labels show the relation field on the child model and its configured `onDelete` action when explicitly specified.
> - Prisma's implicit defaults are not expanded here; only explicit `onDelete` actions are shown.
> - `RefreshToken.revokedAt` is included as an optional timestamp.
> - The custom SQL-only CHECK constraints and `COLLATE "C"` definitions are not expressible in this Prisma schema, so they are not inferred or drawn here.

## ER diagram

```mermaid
erDiagram
    User {
        String id PK
        String email UK
        String password
        String name
        String avatarUrl
        Boolean emailNotifications
        DateTime createdAt
        DateTime updatedAt
        WorkspaceMember_LIST workspaceMemberships
        ProjectMember_LIST projectMemberships
        TaskAssignee_LIST assignments
        Comment_LIST comments
        Mention_LIST mentions
        Attachment_LIST attachments
        Activity_LIST activities
        RefreshToken_LIST refreshTokens
    }
    RefreshToken {
        String id PK
        String userId
        String tokenId UK
        DateTime expiresAt
        DateTime revokedAt
        DateTime createdAt
        DateTime updatedAt
    }
    Workspace {
        String id PK
        String name
        String slug UK
        String ownerId
        DateTime createdAt
        DateTime updatedAt
        WorkspaceMember_LIST members
        Invitation_LIST invitations
        Project_LIST projects
        Label_LIST labels
        Activity_LIST activities
    }
    WorkspaceMember {
        String id PK
        String workspaceId
        String userId
        WorkspaceRole role
        DateTime joinedAt
    }
    Invitation {
        String id PK
        String workspaceId
        String email
        WorkspaceRole role
        String tokenHash UK
        InvitationStatus status
        String invitedById
        DateTime expiresAt
        DateTime acceptedAt
        DateTime createdAt
    }
    Project {
        String id PK
        String workspaceId
        String key
        String name
        String description
        Int nextTaskNumber
        DateTime archivedAt
        String createdById
        DateTime createdAt
        DateTime updatedAt
        ProjectMember_LIST members
        Column_LIST columns
        Task_LIST tasks
        Activity_LIST activities
        Notification_LIST notifications
    }
    ProjectMember {
        String id PK
        String projectId
        String userId
        ProjectRole role
        DateTime joinedAt
    }
    Column {
        String id PK
        String projectId
        String name
        String position
        Boolean isDone
        DateTime createdAt
        DateTime updatedAt
        Task_LIST tasks
    }
    Task {
        String id PK
        String projectId
        String columnId
        Int number
        String title
        String description
        TaskPriority priority
        String position
        DateTime dueDate
        String creatorId
        DateTime completedAt
        String completedById
        DateTime createdAt
        DateTime updatedAt
        TaskAssignee_LIST assignees
        TaskLabel_LIST labels
        ChecklistItem_LIST checklistItems
        Comment_LIST comments
        Attachment_LIST attachments
        Activity_LIST activities
        Notification_LIST notifications
    }
    TaskAssignee {
        String taskId
        String userId
        DateTime assignedAt
    }
    Label {
        String id PK
        String workspaceId
        String name
        String color
        TaskLabel_LIST tasks
    }
    TaskLabel {
        String taskId
        String labelId
    }
    ChecklistItem {
        String id PK
        String taskId
        String content
        Boolean isChecked
        String position
        DateTime createdAt
        DateTime updatedAt
    }
    Comment {
        String id PK
        String taskId
        String authorId
        String body
        DateTime editedAt
        DateTime createdAt
        Mention_LIST mentions
        Notification_LIST notifications
    }
    Mention {
        String id PK
        String commentId
        String mentionedUserId
        DateTime createdAt
    }
    Attachment {
        String id PK
        String taskId
        String uploadedById
        String fileName
        String mimeType
        Int sizeBytes
        String storageKey
        DateTime createdAt
    }
    Activity {
        String id PK
        String workspaceId
        String projectId
        String taskId
        String actorId
        ActivityAction action
        DateTime createdAt
        DateTime updatedAt
    }
    Notification {
        String id PK
        String recipientId
        String actorId
        NotificationType type
        String projectId
        String taskId
        String commentId
        DateTime readAt
        DateTime emailedAt
        DateTime createdAt
    }
    User ||--o{ RefreshToken : "user"
    User ||--o{ Workspace : "owner (Restrict)"
    Workspace ||--o{ WorkspaceMember : "workspace (Cascade)"
    User ||--o{ WorkspaceMember : "user"
    Workspace ||--o{ Invitation : "workspace (Cascade)"
    User ||--o{ Invitation : "invitedBy (SetNull)"
    Workspace ||--o{ Project : "workspace (Cascade)"
    User ||--o{ Project : "createdBy (SetNull)"
    Project ||--o{ ProjectMember : "project (Cascade)"
    User ||--o{ ProjectMember : "user (Cascade)"
    Project ||--o{ Column : "project (Cascade)"
    Project ||--o{ Task : "project (Cascade)"
    Column ||--o{ Task : "column (NoAction)"
    User ||--o{ Task : "creator (SetNull)"
    User ||--o{ Task : "completedBy (SetNull)"
    Task ||--o{ TaskAssignee : "task (Cascade)"
    User ||--o{ TaskAssignee : "user (Cascade)"
    Workspace ||--o{ Label : "workspace (Cascade)"
    Task ||--o{ TaskLabel : "task (Cascade)"
    Label ||--o{ TaskLabel : "label (Cascade)"
    Task ||--o{ ChecklistItem : "task (Cascade)"
    Task ||--o{ Comment : "task (Cascade)"
    User ||--o{ Comment : "author (SetNull)"
    Comment ||--o{ Mention : "comment (Cascade)"
    User ||--o{ Mention : "mentionedUser (Cascade)"
    Task ||--o{ Attachment : "task (Cascade)"
    User ||--o{ Attachment : "uploadedBy (SetNull)"
    Workspace ||--o{ Activity : "workspace (Cascade)"
    Project ||--o{ Activity : "project (Cascade)"
    Task ||--o{ Activity : "task (SetNull)"
    User ||--o{ Activity : "actor (SetNull)"
    User ||--o{ Notification : "recipient (Cascade)"
    User ||--o{ Notification : "actor (SetNull)"
    Project ||--o{ Notification : "project (Cascade)"
    Task ||--o{ Notification : "task (Cascade)"
    Comment ||--o{ Notification : "comment (Cascade)"
```

## Models

### User

`id: String [PK, default]`, `email: String [UQ]`, `password: String`, `name: String`, `avatarUrl: String?`, `emailNotifications: Boolean [default]`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`, `workspaceMemberships: WorkspaceMember[]`, `projectMemberships: ProjectMember[]`, `assignments: TaskAssignee[]`, `comments: Comment[]`, `mentions: Mention[]`, `attachments: Attachment[]`, `activities: Activity[]`, `refreshTokens: RefreshToken[]`

### RefreshToken

`id: String [PK, default]`, `userId: String`, `tokenId: String [UQ]`, `expiresAt: DateTime`, `revokedAt: DateTime?`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`

**Relations:** `user` → `User` (onDelete: `default`)

### Workspace

`id: String [PK, default]`, `name: String`, `slug: String [UQ]`, `ownerId: String`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`, `members: WorkspaceMember[]`, `invitations: Invitation[]`, `projects: Project[]`, `labels: Label[]`, `activities: Activity[]`

**Relations:** `owner` → `User` (onDelete: `Restrict`)

### WorkspaceMember

`id: String [PK, default]`, `workspaceId: String`, `userId: String`, `role: WorkspaceRole [default]`, `joinedAt: DateTime [default]`

**Relations:** `workspace` → `Workspace` (onDelete: `Cascade`); `user` → `User` (onDelete: `default`)

### Invitation

`id: String [PK, default]`, `workspaceId: String`, `email: String`, `role: WorkspaceRole [default]`, `tokenHash: String [UQ]`, `status: InvitationStatus [default]`, `invitedById: String?`, `expiresAt: DateTime`, `acceptedAt: DateTime?`, `createdAt: DateTime [default, timestamp]`

**Relations:** `workspace` → `Workspace` (onDelete: `Cascade`); `invitedBy` → `User` (onDelete: `SetNull`)

### Project

`id: String [PK, default]`, `workspaceId: String`, `key: String`, `name: String`, `description: String?`, `nextTaskNumber: Int [default]`, `archivedAt: DateTime?`, `createdById: String?`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`, `members: ProjectMember[]`, `columns: Column[]`, `tasks: Task[]`, `activities: Activity[]`, `notifications: Notification[]`

**Relations:** `workspace` → `Workspace` (onDelete: `Cascade`); `createdBy` → `User` (onDelete: `SetNull`)

### ProjectMember

`id: String [PK, default]`, `projectId: String`, `userId: String`, `role: ProjectRole [default]`, `joinedAt: DateTime [default]`

**Relations:** `project` → `Project` (onDelete: `Cascade`); `user` → `User` (onDelete: `Cascade`)

### Column

`id: String [PK, default]`, `projectId: String`, `name: String`, `position: String`, `isDone: Boolean [default]`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`, `tasks: Task[]`

**Relations:** `project` → `Project` (onDelete: `Cascade`)

### Task

`id: String [PK, default]`, `projectId: String`, `columnId: String`, `number: Int`, `title: String`, `description: String?`, `priority: TaskPriority [default]`, `position: String`, `dueDate: DateTime?`, `creatorId: String?`, `completedAt: DateTime?`, `completedById: String?`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`, `assignees: TaskAssignee[]`, `labels: TaskLabel[]`, `checklistItems: ChecklistItem[]`, `comments: Comment[]`, `attachments: Attachment[]`, `activities: Activity[]`, `notifications: Notification[]`

**Relations:** `project` → `Project` (onDelete: `Cascade`); `column` → `Column` (onDelete: `NoAction`); `creator` → `User` (onDelete: `SetNull`); `completedBy` → `User` (onDelete: `SetNull`)

### TaskAssignee

`taskId: String`, `userId: String`, `assignedAt: DateTime [default]`

**Relations:** `task` → `Task` (onDelete: `Cascade`); `user` → `User` (onDelete: `Cascade`)

### Label

`id: String [PK, default]`, `workspaceId: String`, `name: String`, `color: String`, `tasks: TaskLabel[]`

**Relations:** `workspace` → `Workspace` (onDelete: `Cascade`)

### TaskLabel

`taskId: String`, `labelId: String`

**Relations:** `task` → `Task` (onDelete: `Cascade`); `label` → `Label` (onDelete: `Cascade`)

### ChecklistItem

`id: String [PK, default]`, `taskId: String`, `content: String`, `isChecked: Boolean [default]`, `position: String`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`

**Relations:** `task` → `Task` (onDelete: `Cascade`)

### Comment

`id: String [PK, default]`, `taskId: String`, `authorId: String?`, `body: String`, `editedAt: DateTime?`, `createdAt: DateTime [default, timestamp]`, `mentions: Mention[]`, `notifications: Notification[]`

**Relations:** `task` → `Task` (onDelete: `Cascade`); `author` → `User` (onDelete: `SetNull`)

### Mention

`id: String [PK, default]`, `commentId: String`, `mentionedUserId: String`, `createdAt: DateTime [default, timestamp]`

**Relations:** `comment` → `Comment` (onDelete: `Cascade`); `mentionedUser` → `User` (onDelete: `Cascade`)

### Attachment

`id: String [PK, default]`, `taskId: String`, `uploadedById: String?`, `fileName: String`, `mimeType: String`, `sizeBytes: Int`, `storageKey: String`, `createdAt: DateTime [default, timestamp]`

**Relations:** `task` → `Task` (onDelete: `Cascade`); `uploadedBy` → `User` (onDelete: `SetNull`)

### Activity

`id: String [PK, default]`, `workspaceId: String`, `projectId: String?`, `taskId: String?`, `actorId: String?`, `action: ActivityAction`, `createdAt: DateTime [default, timestamp]`, `updatedAt: DateTime [timestamp]`

**Relations:** `workspace` → `Workspace` (onDelete: `Cascade`); `project` → `Project` (onDelete: `Cascade`); `task` → `Task` (onDelete: `SetNull`); `actor` → `User` (onDelete: `SetNull`)

### Notification

`id: String [PK, default]`, `recipientId: String`, `actorId: String?`, `type: NotificationType`, `projectId: String?`, `taskId: String?`, `commentId: String?`, `readAt: DateTime?`, `emailedAt: DateTime?`, `createdAt: DateTime [default, timestamp]`

**Relations:** `recipient` → `User` (onDelete: `Cascade`); `actor` → `User` (onDelete: `SetNull`); `project` → `Project` (onDelete: `Cascade`); `task` → `Task` (onDelete: `Cascade`); `comment` → `Comment` (onDelete: `Cascade`)

