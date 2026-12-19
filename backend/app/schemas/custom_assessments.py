"""Strict inputs for the Super Admin Custom Assessment Creator."""
from pydantic import BaseModel, ConfigDict, Field, field_validator


class LinkAssessment(BaseModel):
    model_config = ConfigDict(extra='forbid')
    assessmentId: str = Field(min_length=1, max_length=100)


class GenerateCandidate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=200, pattern=r'^[^\r\n<>]+$')
    email: str = Field(min_length=3, max_length=254, pattern=r'^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$')

    @field_validator('name', 'email', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value


class SendEmails(BaseModel):
    model_config = ConfigDict(extra='forbid')
    candidateKeys: list[str] = Field(min_length=1, max_length=100)

    @field_validator('candidateKeys')
    @classmethod
    def keys(cls, value):
        if any(not key or len(key) > 100 for key in value):
            raise ValueError('Invalid candidate reference')
        return list(dict.fromkeys(value))


class SyncReports(BaseModel):
    """`onlyStale` is the automatic sync on opening an assessment; the button syncs everyone."""
    model_config = ConfigDict(extra='forbid')
    onlyStale: bool = False
