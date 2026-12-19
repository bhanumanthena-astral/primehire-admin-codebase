"""Additive indexes for custom-assessment attempt status and stored reports; no record is changed."""
from app.models.custom_assessments import REPORT_INDEXES
from app.models.recruitment import now


async def upgrade(db, *, dry_run=False):
    plan = {'version': '014_custom_assessment_reports_v2', 'backfill': False,
        'indexes': {collection: [options['name'] for _, options in entries] for collection, entries in REPORT_INDEXES.items()}}
    if dry_run:
        return plan
    if db.name != 'primehire_admin_v2':
        raise RuntimeError('Refusing Custom Assessment report migration outside V2')
    for collection, entries in REPORT_INDEXES.items():
        for keys, options in entries:
            await db[collection].create_index(keys, **options)
    await db['migrations'].update_one({'version': plan['version']}, {'$setOnInsert': {'appliedAt': now()}}, upsert=True)
    return {**plan, 'status': 'applied'}
