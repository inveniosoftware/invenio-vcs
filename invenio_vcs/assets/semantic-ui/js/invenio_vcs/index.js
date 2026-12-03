/*
 * SPDX-FileCopyrightText: 2023 CERN.
 * SPDX-License-Identifier: MIT
 */
import $ from "jquery";
import { i18next } from "@translations/invenio_vcs/i18next";

function addResultMessage(element, color, icon, message) {
  element.classList.remove("hidden");
  element.classList.add(color);
  element.querySelector(`.icon`).className = `${icon} small icon`;
  element.querySelector(".content").textContent = message;
}

// function from https://www.w3schools.com/js/js_cookies.asp
function getCookie(cname) {
  let name = cname + "=";
  let decodedCookie = decodeURIComponent(document.cookie);
  let ca = decodedCookie.split(";");
  for (let i = 0; i < ca.length; i++) {
    let c = ca[i];
    while (c.charAt(0) == " ") {
      c = c.substring(1);
    }
    if (c.indexOf(name) == 0) {
      return c.substring(name.length, c.length);
    }
  }
  return "";
}

const REQUEST_HEADERS = {
  "Content-Type": "application/json",
  "X-CSRFToken": getCookie("csrftoken"),
};

const PROVIDER_DISPLAY_NAMES = {
  github: "GitHub",
  gitlab: "GitLab",
};

const sync_button = document.getElementById("sync_repos");
if (sync_button) {
  sync_button.addEventListener("click", function () {
    const resultMessage = document.getElementById("sync-result-message");
    const loaderIcon = document.getElementById("loader_icon");
    const buttonTextElem = document.getElementById("sync_repos_btn_text");
    const buttonText = buttonTextElem.innerHTML;
    const loadingText = sync_button.dataset.loadingText;
    const provider = sync_button.dataset.provider;
    const providerName = PROVIDER_DISPLAY_NAMES[provider] || provider;

    const url = `/api/user/vcs/${provider}/repositories/sync`;
    const request = new Request(url, {
      method: "POST",
      headers: REQUEST_HEADERS,
    });

    buttonTextElem.innerHTML = loadingText;
    loaderIcon.classList.add("loading");

    async function fetchWithTimeout(url, options, timeout = 100000) {
      /** Timeout set to 100000 ms = 1m40s .*/

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout)

      try {
        const response = await fetch(url, {
          ...options,
          signal: controller.signal
        })

        clearTimeout(timeoutId);
        return response;
      } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === "AbortError") {
          throw new Error("timeout");
        }
        throw err;
      }
    }

    syncRepos(request);

    async function syncRepos(request) {
      try {
        const response = await fetchWithTimeout(request);
        loaderIcon.classList.remove("loading");
        sync_button.classList.add("disabled");
        buttonTextElem.innerHTML = buttonText;

        // A normal successful sync returns an empty body
        let data = null;
        try {
          data = await response.json();
        } catch (e) {
          data = null;
        }

        if (data && data.reauth_required && data.authorize_url) {
          addResultMessage(
            resultMessage,
            "warning",
            "key",
            i18next.t(
              "{{provider}} needs an additional permission to finish syncing. Redirecting you to approve it...",
              { provider: providerName }
            )
          );
          window.location.href = data.authorize_url;
          return;
        }

        if (response.ok) {
          addResultMessage(
            resultMessage,
            "positive",
            "checkmark",
            i18next.t(
              "Repository sync started in the background. Please reload the page in about a minute."
            )
          );
          sync_button.classList.remove("disabled");
          setTimeout(function () {
            resultMessage.classList.add("hidden");
          }, 10000);
        } else if (response.status === 403 && data && data.message) {
          // Locked until the user confirms it's them by email.
          addResultMessage(resultMessage, "warning", "lock", data.message);
          sync_button.classList.remove("disabled");
        } else {
          addResultMessage(
            resultMessage,
            "negative",
            "cancel",
            i18next.t(
              "The repository sync failed (status {{status}}). Please try again later.",
              { status: response.status }
            )
          );
          setTimeout(function () {
            resultMessage.classList.add("hidden");
          }, 10000);
          sync_button.classList.remove("disabled");
        }
      } catch (error) {
        loaderIcon.classList.remove("loading");
        if(error.message === "timeout"){
          addResultMessage(
            resultMessage,
            "warning",
            "hourglass",
            i18next.t(
              "This action seems to take some time, refresh the page after several minutes to inspect the synchronisation."
            )
          );
        }
        else {
          addResultMessage(
            resultMessage,
            "negative",
            "cancel",
            i18next.t("There has been a problem: {{error}}", { error })
          );
           setTimeout(function () {
            resultMessage.classList.add("hidden");
          }, 7000);
        }
      }
    }
  });

  // If auto_sync, finish the sync automatically
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("auto_sync") === "1") {
    urlParams.delete("auto_sync");
    const cleanQuery = urlParams.toString();
    const cleanUrl =
      window.location.pathname +
      (cleanQuery ? `?${cleanQuery}` : "") +
      window.location.hash;
    window.history.replaceState(null, "", cleanUrl);
    sync_button.click();
  }
}

const repositories = document.getElementsByClassName("repository-item");
if (repositories) {
  for (const repo of repositories) {
    const toggleSwitch = repo.getElementsByClassName("repo-switch").item(0);
    if (!toggleSwitch) continue;
    toggleSwitch.addEventListener("change", function (event) {
      sendEnableDisableRequest(event.target.checked, repo);
    });
  }
}

function sendEnableDisableRequest(checked, repo) {
  const input = repo.querySelector("input[data-repo-id]");
  const repo_id= input.getAttribute("data-repo-id");
  const provider = input.getAttribute("data-provider");
  const switchMessage = repo.querySelector(".repo-switch-message");

  let url;
  if (checked === true) {
    url = `/api/user/vcs/${provider}/repositories/${repo_id}/enable`;
  } else if (checked === false) {
    url = `/api/user/vcs/${provider}/repositories/${repo_id}/disable`;
  }

  const request = new Request(url, {
    method: "POST",
    headers: REQUEST_HEADERS,
  });

  sendRequest(request);

  async function sendRequest(request) {
    try {
      const response = await fetch(request);
      if (response.ok) {
        addResultMessage(
          switchMessage,
          "positive",
          "checkmark",
          i18next.t("Repository enabled successfully. Please reload the page.")
        );
        setTimeout(function () {
          switchMessage.classList.add("hidden");
        }, 10000);
      } else if (response.status === 403) {
        // Locked until the user confirms it's them by email.
        const body = await response.json();
        input.checked = !checked;
        addResultMessage(switchMessage, "warning", "lock", body.message);
      } else {
        addResultMessage(
          switchMessage,
          "negative",
          "cancel",
          i18next.t(
            "Failed to update repository (status {{status}}). Please try again later.",
            { status: response.status }
          )
        );
        setTimeout(function () {
          switchMessage.classList.add("hidden");
        }, 5000);
      }
    } catch (error) {
      addResultMessage(
        switchMessage,
        "negative",
        "cancel",
        i18next.t("There has been a problem: {{error}}", { error })
      );
      setTimeout(function () {
        switchMessage.classList.add("hidden");
      }, 7000);
    }
  }
}

// ON OFF toggle a11y
const $onOffToggle = $(".toggle.on-off.repo-switch");

$onOffToggle &&
  $onOffToggle.on("change", (event) => {
    const target = $(event.target);
    const $onOffToggleCheckedAriaLabel = target.data("checked-aria-label");
    const $onOffToggleUnCheckedAriaLabel = target.data("unchecked-aria-label");
    if (event.target.checked) {
      target.attr("aria-label", $onOffToggleCheckedAriaLabel);
    } else {
      target.attr("aria-label", $onOffToggleUnCheckedAriaLabel);
    }
  });
