
# HSK Test Center System
## Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ EXAM_ATTEMPTS : takes
    HSK_LEVELS ||--o{ EXAMS : contains
    HSK_LEVELS ||--o{ QUESTIONS : classifies
    EXAMS ||--o{ EXAM_QUESTIONS : includes
    QUESTIONS ||--o{ EXAM_QUESTIONS : assigned
    QUESTIONS ||--o{ OPTIONS : has
    EXAM_ATTEMPTS ||--o{ ANSWERS : stores
    EXAM_ATTEMPTS ||--o| RESULTS : generates
    RESULTS ||--o| CERTIFICATES : qualifies
    USERS ||--o{ AUDIT_LOGS : creates
```

