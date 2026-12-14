# Source lineage and conflicts resolved

Read actual v3.0 master, v3.1 execution roadmap/work-item list/release gates, v3.2 prompt generator and 123 scenario entries. This v3.3 file set preserves all IDs and named foundational technologies but changes earlier unverified pilot assumptions.

**Major resolution:** v3.0 claimed two specific merchant archetypes and external merchant signoff. User clarified no reference business exists. The v3.3 master disclaims real participants and replaces domain-specific fields with configurable item attributes. Earlier requirements that implied a real customer workflow are preserved as hypotheses or internal synthetic test cases, not facts.

**Scope risk:** v3.0 inventory and POS logic is stock-led; a generally configurable business identity and catalog **does not** make service appointments, manufacturing, subscriptions sold by merchants or regulated verticals implemented. G-02/G-15 require explicit capability decisions.

**Evidence risk:** A synthetic UAT and security hardening result cannot stand in for external customer validation or legal review. G-16/G-17 remain pending.

**Technology:** Node/NestJS/Postgres/Prisma/Redis/BullMQ and outbox preserved. ADR-024/G-18 holds unfinalized UI/auth/testing/provider choices until approval.

Originals under `archive/` are historical and explicitly superseded by `MASTER_BLUEPRINT.md` in the pack.

## v3.4 repository adoption

The [repository adoption audit](../../docs/transition/REPOSITORY_ADOPTION_AUDIT.md) records the live checkout, upstream source, approval differences and evidence. The v3.4 transition pack at its sibling path is a source snapshot. The master in this directory carries forward the repository's approved sections 23.4 and 23.5 and is the sole active master.
