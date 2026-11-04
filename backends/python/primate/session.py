from contextvars import ContextVar


class SessionInstance:
  def __init__(self, session, helpers):
    self.session = session
    self.helpers = helpers

  @property
  def id(self):
    return self.session.id

  @property
  def exists(self):
    return bool(self.session.exists)

  async def create(self, data):
    await self.session.create(data)

  async def get(self):
    return await self.session.get()

  async def try_get(self):
    try:
      return await self.session.try_get() or {}
    except AttributeError:
      return {}

  async def set(self, data):
    await self.session.set(data)

  async def destroy(self):
    await self.session.destroy()


class Session:
  """Session management singleton"""

  _current = ContextVar("primate_session", default=None)

  @classmethod
  def set_current(cls, session_instance):
    """Set current session instance (called by framework)"""
    cls._current.set(session_instance)

  @classmethod
  def id(cls):
    """Get session ID"""
    current = cls._current.get()
    return current.id if current else None

  @classmethod
  def exists(cls):
    """Check if session exists"""
    current = cls._current.get()
    return current.exists if current else False

  @classmethod
  async def create(cls, data):
    """Create new session with data"""
    current = cls._current.get()
    if current:
      await current.create(data)

  @classmethod
  async def get(cls):
    """Get session data"""
    current = cls._current.get()
    return await current.get() if current else {}

  @classmethod
  async def try_get(cls):
    """Try to get session data"""
    current = cls._current.get()
    return await current.try_get() if current else {}

  @classmethod
  async def set(cls, data):
    """Set session data"""
    current = cls._current.get()
    if current:
      await current.set(data)

  @classmethod
  async def destroy(cls):
    """Destroy session"""
    current = cls._current.get()
    if current:
      await current.destroy()
