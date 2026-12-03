# SPDX-FileCopyrightText: 2026 CERN.
# SPDX-License-Identifier: MIT

"""GitHubProviderFactory tests."""

from invenio_vcs.contrib.github import GitHubProviderFactory


def _scope(factory):
    return factory.oauth_remote_config["params"]["request_token_params"]["scope"]


def test_defaults_to_full_repo_access():
    """Without `public_only`, both the allowed type and scope stay unchanged."""
    factory = GitHubProviderFactory(
        base_url="https://github.com", webhook_receiver_url="http://localhost/"
    )
    assert factory.provider_specific_config["allowed_repository_type"] == "all"
    scope = _scope(factory)
    assert "repo" in scope.split(",")
    assert "admin:repo_hook" in scope.split(",")
    assert "public_repo" not in scope.split(",")


def test_explicit_allowed_repository_type_alone_does_not_narrow_scope():
    """Setting `allowed_repository_type=public` via `config` alone does
    not change the requested scope.
    """
    factory = GitHubProviderFactory(
        base_url="https://github.com",
        webhook_receiver_url="http://localhost/",
        config={"allowed_repository_type": "public"},
    )
    assert factory.provider_specific_config["allowed_repository_type"] == "public"
    scope = _scope(factory)
    assert "repo" in scope.split(",")
    assert "admin:repo_hook" in scope.split(",")


def test_public_only_sets_allowed_repository_type_and_narrows_scope():
    """`public_only=True` sets both `allowed_repository_type` and the scope."""
    factory = GitHubProviderFactory(
        base_url="https://github.com",
        webhook_receiver_url="http://localhost/",
        public_only=True,
    )
    assert factory.provider_specific_config["allowed_repository_type"] == "public"
    scope = _scope(factory)
    assert scope.split(",") == ["read:user", "user:email", "read:org", "public_repo"]
