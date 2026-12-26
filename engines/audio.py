"""Optional local original-audio generator. MusicGen/AudioGen weights are non-commercial."""
import argparse
import os

parser=argparse.ArgumentParser()
parser.add_argument("--kind",choices=("music","sound"),required=True)
parser.add_argument("--prompt",required=True)
parser.add_argument("--seconds",type=float,default=5)
parser.add_argument("--out",required=True)
args=parser.parse_args()
seconds=max(1,min(15,args.seconds))

if args.kind=="music":
    from transformers import AutoProcessor, MusicgenForConditionalGeneration
    import scipy.io.wavfile as wav
    import torch
    model_id="facebook/musicgen-small"
    processor=AutoProcessor.from_pretrained(model_id)
    model=MusicgenForConditionalGeneration.from_pretrained(model_id)
    # CPU avoids unsupported Metal operators on smaller Apple Silicon systems.
    model.eval()
    inputs=processor(text=[args.prompt],padding=True,return_tensors="pt")
    with torch.inference_mode():
        output=model.generate(**inputs, max_new_tokens=int(seconds*50),do_sample=True)
    audio=output[0].detach().cpu().float().numpy().T
    wav.write(args.out,model.config.audio_encoder.sampling_rate,audio)
else:
    from audiocraft.models import AudioGen
    import soundfile as sf
    model=AudioGen.get_pretrained("facebook/audiogen-medium",device="cpu")
    model.set_generation_params(duration=seconds)
    audio=model.generate([args.prompt])[0].detach().cpu().float().numpy().T
    sf.write(args.out,audio,model.sample_rate)
