/** What Xbox Live said to adding or removing a friend. */
export type FriendOutcome =
    /** Added: they had sent us a request, or removed */
    | { kind: "done" }
    /** We sent them a request instead (they hadn't sent one) */
    | { kind: "requested" }
    /** Too many changes; wait this long */
    | { kind: "rate-limited"; retryAfterSeconds: number }
    /** 1011 (forbidden) or 1049 (their privacy settings): the account can't be friended */
    | { kind: "refused"; code: number }
    /** 1028: the friends list is full (1000) */
    | { kind: "list-full" }
    | { kind: "failed"; message: string };
