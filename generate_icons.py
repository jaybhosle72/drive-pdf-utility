import os
from PIL import Image, ImageDraw

# Create icons folder
os.makedirs('icons', exist_ok=True)

def create_icon(size):
    # Create image with transparent background
    img = Image.new('RGBA', (size, size), color=(0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Padding and border thickness
    padding = max(1, size // 12)
    border_width = max(1, size // 16)
    
    # Draw background circle (dark slate with neon blue border)
    draw.ellipse(
        [padding, padding, size - padding, size - padding], 
        fill=(15, 23, 42, 240), 
        outline=(56, 189, 248, 255), 
        width=border_width
    )
    
    # Draw a neon blue download arrow in the center
    cx = size // 2
    cy = size // 2
    
    # Scale coordinates based on size
    arrow_width = max(1, size // 10)
    arrow_height = size // 4
    
    # Draw arrow stem
    draw.rectangle(
        [cx - arrow_width, cy - arrow_height, cx + arrow_width, cy + arrow_width // 2], 
        fill=(56, 189, 248, 255)
    )
    
    # Draw arrow head
    head_width = max(3, size // 4)
    draw.polygon(
        [
            (cx - head_width, cy + arrow_width // 2), 
            (cx + head_width, cy + arrow_width // 2), 
            (cx, cy + arrow_height + arrow_width // 2)
        ], 
        fill=(56, 189, 248, 255)
    )
    
    # Save image
    img.save(f'icons/icon{size}.png')

# Generate icons
for s in [16, 48, 128]:
    create_icon(s)
print("Icons generated successfully.")
