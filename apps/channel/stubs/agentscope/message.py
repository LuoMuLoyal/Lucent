
class Msg:
    def __init__(self, *a, **k):
        for key, val in k.items():
            setattr(self, key, val)
class TextBlock(dict):
    pass
class ToolResultState:
    DONE = "done"
class URLSource:
    def __init__(self, *a, **k):
        pass
