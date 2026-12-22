# In development, give each checkout its own session cookie so several dev servers can run at once.
#
# The default cookie name comes from the app ("_web_session"), so every dev server — including the ones running from
# other git worktrees on their own ports — writes the SAME cookie on a shared host (localhost, 127.0.0.1). Because each
# worktree has its own secret_key_base, one server's cookie is undecryptable to another: whichever server you touched
# last wins, the others see an empty session, and the next write (a style save, say) fails CSRF ("couldn't save") or
# bounces you to /start. Keying the dev cookie by the checkout's secret gives each its own jar, so they stop clobbering
# each other. Production is untouched (default cookie name).
if Rails.env.development?
  suffix = Digest::SHA256.hexdigest(Rails.application.secret_key_base)[0, 8]
  Rails.application.config.session_store :cookie_store, key: "_web_session_#{suffix}"
end
