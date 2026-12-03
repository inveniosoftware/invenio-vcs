# SPDX-FileCopyrightText: 2023 CERN.
# SPDX-License-Identifier: MIT

"""Test invenio-vcs views."""

from unittest.mock import patch

from flask import url_for
from flask_security import login_user
from invenio_accounts.testutils import login_user_via_session, reauth_user_via_session
from invenio_db import db

from invenio_vcs.generic_models import GenericRepository
from invenio_vcs.service import VCSService


def test_api_sync(
    app,
    client,
    test_user,
    vcs_service: VCSService,
    test_generic_repositories: list[GenericRepository],
):
    # Login the user
    login_user(test_user)
    login_user_via_session(client, email=test_user.email)

    assert len(list(vcs_service.user_available_repositories)) == 0
    res = client.post(
        url_for(
            "invenio_vcs_api.sync_user_repositories",
            provider=vcs_service.provider.factory.id,
        )
    )
    assert res.status_code == 200
    assert len(list(vcs_service.user_available_repositories)) == len(
        test_generic_repositories
    )


def test_api_enable_repository_error_is_handled(
    app,
    client,
    test_user,
    vcs_service: VCSService,
):
    """A failure inside enable_repository should be caught and returned as a 400.

    Regression test for a bug where @blueprint.route() being the innermost
    decorator caused Flask to register the raw, undecorated view function,
    silently bypassing vcs_error_handler (and require_vcs_connected /
    login_required) entirely. Before the fix, an exception here would blow
    through as an unhandled 500 instead of the intended 400.
    """
    login_user(test_user)
    login_user_via_session(client, email=test_user.email)
    reauth_user_via_session(client)

    with patch.object(
        VCSService, "enable_repository", side_effect=RuntimeError("boom")
    ):
        res = client.post(
            url_for(
                "invenio_vcs_api.enable_repository",
                provider=vcs_service.provider.factory.id,
                repository_id="1",
            )
        )

    assert res.status_code == 400


def test_api_disable_repository_error_is_handled(
    app,
    client,
    test_user,
    vcs_service: VCSService,
):
    """A failure inside disable_repository should be caught and returned as a 400.

    Same regression as test_api_enable_repository_error_is_handled, but for
    the disable route.
    """
    login_user(test_user)
    login_user_via_session(client, email=test_user.email)
    reauth_user_via_session(client)

    with patch.object(
        VCSService, "disable_repository", side_effect=RuntimeError("boom")
    ):
        res = client.post(
            url_for(
                "invenio_vcs_api.disable_repository",
                provider=vcs_service.provider.factory.id,
                repository_id="1",
            )
        )

    assert res.status_code == 400


def test_api_enable_and_disable_are_locked(
    app,
    client,
    test_user,
    vcs_service: VCSService,
):
    """Turning a repository on or off waits until the user confirms it's them."""
    login_user(test_user)
    login_user_via_session(client, email=test_user.email)
    provider = vcs_service.provider.factory.id

    with patch.object(VCSService, "enable_repository") as enable_repository:
        res = client.post(
            url_for(
                "invenio_vcs_api.enable_repository",
                provider=provider,
                repository_id="1",
            )
        )
    assert res.status_code == 403
    assert "confirm it's you" in res.get_json()["message"]
    enable_repository.assert_not_called()

    with patch.object(VCSService, "disable_repository") as disable_repository:
        res = client.post(
            url_for(
                "invenio_vcs_api.disable_repository",
                provider=provider,
                repository_id="1",
            )
        )
    assert res.status_code == 403
    disable_repository.assert_not_called()


def test_api_sync_scope_approval_waits_for_confirmation(
    app,
    client,
    test_user,
    vcs_service: VCSService,
):
    """Approving missing scopes links the account again, so it is locked too.

    Without the lock the page would send the user to approve the scopes, get
    sent back because linking is locked, and sync again, in a loop.
    """
    login_user(test_user)
    login_user_via_session(client, email=test_user.email)
    remote_account = vcs_service.provider.oauth_remote_account
    remote_account.extra_data = {
        **remote_account.extra_data,
        "needs_scope_reauth": True,
    }
    db.session.commit()
    sync_url = url_for(
        "invenio_vcs_api.sync_user_repositories",
        provider=vcs_service.provider.factory.id,
    )

    res = client.post(sync_url)
    assert res.status_code == 403
    assert "authorize_url" not in res.get_json()

    reauth_user_via_session(client)
    res = client.post(sync_url)
    assert res.status_code == 403
    assert res.get_json()["authorize_url"]
