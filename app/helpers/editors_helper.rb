module EditorsHelper
  def avatar(initial, color, size: nil)
    tag.span initial, class: [ "avatar", "avatar--#{color}", ("avatar--#{size}" if size) ]
  end
end
