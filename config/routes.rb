Rails.application.routes.draw do
  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", as: :rails_health_check

  # Render dynamic PWA files from app/views/pwa/* (remember to link manifest in application.html.erb)
  # get "manifest" => "rails/pwa#manifest", as: :pwa_manifest
  # get "service-worker" => "rails/pwa#service_worker", as: :pwa_service_worker

  # Defines the root path route ("/")
  root "pages#home"

  get "start" => "onboarding#show", as: :onboarding
  # The questions the story's idea step deals, each with its problem scene (config/demo_questions.yml, config/demos).
  get "start/questions" => "onboarding#questions", as: :onboarding_questions
  get "start/auth_build" => "onboarding#auth_build", as: :onboarding_auth_build
  # Generations of a new idea step, not linked from anywhere: /start/ideas is the newest, /start/ideas/2 the second.
  get "start/ideas(/:gen)" => "onboarding#ideas", as: :onboarding_ideas
  resource :pledge, only: %i[create update]
  # Where you are in onboarding, kept as you go (OnboardingVisit).
  resource :visit, only: :update
  resource :editor, only: :show
  # The docs as a public page; in the editor they're the √ pane (DocsController).
  get "docs" => "docs#show", as: :docs
  # Question cards made into a problem and the tools to answer it (DemosController).
  resources :demos, only: %i[index show], param: :slug
  resources :scenes, only: %i[show create update] do
    # Shipping a video: its MP4 and a line about it (ShipsController)
    resource :ship, only: :create
    # An example's copy, back to the example's code
    post :reset, on: :member
  end
  # The looks a video can be rendered in (StylesController): the editor's Style tab makes and edits them.
  resources :styles, only: %i[index create update destroy]
  # A scene's latest frame as a JPEG, by signed id, for Slack to fetch (FramesController)
  get "frames/:id" => "frames#show", as: :frame
  resource :heartbeat, only: %i[show create]

  # The links in π's Slack messages (Nudge::Message): the button, and stopping the messages.
  get "n/:token" => "nudge_links#show", as: :nudge_link
  get "n/:token/stop" => "nudge_links#stop", as: :nudge_stop
  post "n/:token/stop" => "nudge_links#mute"
  delete "n/:token/stop" => "nudge_links#unmute"

  # PostHog, through our own domain (IngestController).
  match "ingest/*path" => "ingest#forward", via: %i[get post options], format: false

  # Hack Club Auth. Signing in is a POST to /auth/hackclub (OmniAuth's middleware), which comes back here.
  get "auth/:provider/callback" => "sessions#create", as: :auth_callback
  get "auth/failure" => "sessions#failure", as: :auth_failure
  delete "logout" => "sessions#destroy", as: :logout

  # Shortcuts for working on the app locally, never routed anywhere else (DevController).
  if Rails.env.development?
    get "dev/sign_in(/:id)" => "dev#sign_in", as: :dev_sign_in
    # Hack Club Auth's stand-in for onboarding's sign-in (Rails.configuration.x.dev_auth)
    post "dev/auth" => "dev#auth", as: :dev_auth
    post "dev/approve/:id" => "dev#approve", as: :dev_approve

    # The in-repo knowledge base (docs/), browsable and commentable (KbController). Comments land in an inbox
    # file Claude reads directly. Specific routes before the catch-all so they aren't swallowed by kb/*path.
    get  "kb" => "kb#index", as: :kb
    get  "kb/comments.json" => "kb#comments_index", as: :kb_comments
    post "kb/comments" => "kb#create_comment"
    post "kb/comments/:id/resolve" => "kb#resolve_comment", as: :kb_resolve_comment
    get  "kb/asset/*path" => "kb#asset", as: :kb_asset, format: false
    get  "kb/*path" => "kb#show", as: :kb_doc, format: false
  end
end
