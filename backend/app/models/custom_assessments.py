"""Custom assessment links and their candidates, scoped to one organization.

Identities are deterministic, so the primary key alone prevents duplicates even
before the secondary unique indexes exist.
"""
import hashlib
import uuid

INDEXES = {
    'custom_assessment_links': [
        ([('orgId', 1), ('assessmentId', 1)], {'unique': True, 'name': 'custom_asm_link'}),
        ([('orgId', 1), ('createdAt', -1)], {'name': 'custom_asm_links_listing'}),
    ],
    'custom_assessment_candidates': [
        ([('orgId', 1), ('assessmentId', 1), ('emailHash', 1)], {'unique': True, 'name': 'custom_asm_candidate'}),
        ([('orgId', 1), ('candidateKey', 1)], {'unique': True, 'name': 'custom_asm_candidate_key'}),
        ([('orgId', 1), ('assessmentId', 1), ('createdAt', -1)], {'name': 'custom_asm_candidates_listing'}),
    ],
}


def link_identity(org_id, assessment_id):
    return 'custom_link:' + hashlib.sha256(f'{org_id}\0{assessment_id}'.encode()).hexdigest()


def provider_candidate_id(org_id, assessment_id, email):
    """Stable ID sent to PrimeHire: the same person cannot get a second interview."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f'primehire-custom-assessment:{org_id}:{assessment_id}:{email.lower()}'))
