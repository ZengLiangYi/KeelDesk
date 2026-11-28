-- Workline MVP schema: threads, tasks, and notes

CREATE TABLE threads (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'work' CHECK (scope IN ('work', 'life')),
    mode TEXT NOT NULL DEFAULT 'active' CHECK (mode IN ('active', 'maintain', 'paused', 'archived')),
    pinned_doc TEXT NOT NULL DEFAULT '',
    milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
    pause_note TEXT NOT NULL DEFAULT '',
    next_review_date DATE NULL,
    sort_order INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tasks (
    id UUID PRIMARY KEY,
    thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'waiting', 'done')),
    waiting_note TEXT NOT NULL DEFAULT '',
    waiting_since TIMESTAMPTZ NULL,
    subtasks JSONB NOT NULL DEFAULT '[]'::jsonb,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL
);

CREATE TABLE notes (
    id UUID PRIMARY KEY,
    thread_id UUID NULL REFERENCES threads(id) ON DELETE SET NULL,
    content TEXT NOT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tasks_thread_id ON tasks(thread_id);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_completed_at ON tasks(completed_at);
CREATE INDEX idx_notes_created_at_desc ON notes(created_at DESC);
CREATE INDEX idx_notes_thread_id ON notes(thread_id);
CREATE INDEX idx_threads_mode_next_review_date ON threads(mode, next_review_date);
