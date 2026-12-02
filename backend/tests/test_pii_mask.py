from app.services.pii import mask_email, mask_phone


def test_contact_masks_use_dots_and_keep_only_allowed_digits():
    assert mask_email("user@example.com") == "u...@example.com"
    assert mask_phone("+91 98765 43210") == "+91-......3210"
    assert mask_phone("9876543210") == "......3210"
    assert mask_phone("123") == "...."
