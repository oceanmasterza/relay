from PIL import Image, ImageDraw
from pathlib import Path

root = Path(__file__).resolve().parent.parent
image = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((8, 8, 248, 248), radius=62, fill='#69ddbc')
# Relay's existing diagonal download arrow, kept bold at tray sizes.
draw.line([(72, 72), (178, 178)], fill='#132d30', width=25)
draw.line([(108, 178), (178, 178), (178, 108)], fill='#132d30', width=25, joint='curve')
image.save(root / 'windows' / 'Relay.ico', sizes=[(16,16),(20,20),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
image.save(root / 'output' / 'relay-icon.png')
