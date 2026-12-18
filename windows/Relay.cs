using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using System.Drawing;

class RelayContext : ApplicationContext {
    NotifyIcon tray; Process backend; readonly string data; readonly string url="http://127.0.0.1:8788";
    readonly object logLock=new object(); bool stopping=false; bool owns=false;
    public RelayContext(bool background, bool smoke) {
        data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RelayXDCC","data");
        string overrideDir=Environment.GetEnvironmentVariable("RELAY_DATA_DIR"); if(!String.IsNullOrEmpty(overrideDir)) data=overrideDir;
        Directory.CreateDirectory(data);
        if(!Healthy()) {
            var start=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"runtime","node.exe"),"\""+Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"src","main.mjs")+"\"");
            start.WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory;start.UseShellExecute=false;start.CreateNoWindow=true;
            start.RedirectStandardOutput=true;start.RedirectStandardError=true;start.EnvironmentVariables["RELAY_DATA_DIR"]=data;start.EnvironmentVariables["RELAY_PORT"]="8788";
            backend=new Process();backend.StartInfo=start;backend.EnableRaisingEvents=true;
            backend.OutputDataReceived+=(s,e)=>Log(e.Data);backend.ErrorDataReceived+=(s,e)=>Log(e.Data);
            backend.Start();owns=true;backend.BeginOutputReadLine();backend.BeginErrorReadLine();
            bool ready=false;var startup=Stopwatch.StartNew();while(startup.ElapsedMilliseconds<60000){if(backend.HasExited)break;if(Healthy()){ready=true;break;}Thread.Sleep(100);}
            if(!ready)throw new Exception("Relay could not start. Port 8788 may already be in use. See "+Path.Combine(data,"relay.log"));
        }
        if(smoke){if(owns)StopBackend();Environment.Exit(0);}
        tray=new NotifyIcon();tray.Text="Relay XDCC — download manager";tray.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var menu=new ContextMenuStrip();menu.Items.Add("Open Relay",null,(s,e)=>Open());menu.Items.Add("Open downloads folder",null,(s,e)=>Process.Start("explorer.exe",Downloads()));
        menu.Items.Add(new ToolStripSeparator());menu.Items.Add("Exit Relay (keep partial files)",null,(s,e)=>Quit());tray.ContextMenuStrip=menu;tray.DoubleClick+=(s,e)=>Open();tray.Visible=true;
        if(!background)Open();
    }
    void Log(string message){if(message==null)return;lock(logLock){try{string file=Path.Combine(data,"relay.log");if(File.Exists(file)&&new FileInfo(file).Length>5*1024*1024)File.WriteAllText(file,"");File.AppendAllText(file,DateTime.Now.ToString("s")+" "+message+Environment.NewLine);}catch{}}}
    string Key(){return File.ReadAllText(Path.Combine(data,"api-key.txt")).Trim();}
    string Downloads(){string settings=Path.Combine(data,"download-settings.json");if(File.Exists(settings)){var values=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(settings));object directory;if(values.TryGetValue("directory",out directory)&&directory is string&&Path.IsPathRooted((string)directory))return (string)directory;}return Path.Combine(data,"downloads");}
    bool Healthy(){try{var req=(HttpWebRequest)WebRequest.Create(url+"/api/v1/status");req.Timeout=500;req.Headers["Authorization"]="Bearer "+Key();using(var res=req.GetResponse())using(var reader=new StreamReader(res.GetResponseStream()))return reader.ReadToEnd().Contains("\"app\":\"relay-xdcc\"");}catch{return false;}}
    public void Open(){Process.Start(new ProcessStartInfo(url+"/#key="+Uri.EscapeDataString(Key())){UseShellExecute=true});}
    void StopBackend(){var req=(HttpWebRequest)WebRequest.Create(url+"/api/v1/shutdown");req.Method="POST";req.ContentLength=0;req.Timeout=5000;req.Headers["Authorization"]="Bearer "+Key();using(req.GetResponse()){}if(backend!=null&&!backend.WaitForExit(10000))throw new Exception("Relay is still closing its connections. Please try Exit again shortly.");}
    void Quit(){if(stopping)return;stopping=true;try{StopBackend();tray.Visible=false;tray.Dispose();ExitThread();}catch(Exception e){MessageBox.Show(e.Message,"Relay XDCC");stopping=false;}}
}
static class Program {
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        bool smoke=Array.IndexOf(args,"--smoke")>=0;bool background=Array.IndexOf(args,"--background")>=0;
        using(var mutex=new Mutex(false,"Local\\RelayXDCC")) {
          bool acquired=false;try{acquired=mutex.WaitOne(0);}catch(AbandonedMutexException){acquired=true;}
          if(!acquired&&!smoke){if(!background){string dir=Environment.GetEnvironmentVariable("RELAY_DATA_DIR")??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RelayXDCC","data");string file=Path.Combine(dir,"api-key.txt");if(File.Exists(file))Process.Start(new ProcessStartInfo("http://127.0.0.1:8788/#key="+Uri.EscapeDataString(File.ReadAllText(file).Trim())){UseShellExecute=true});}return 0;}
          try{Application.Run(new RelayContext(background,smoke));return 0;}catch(Exception e){if(!smoke)MessageBox.Show(e.Message,"Relay XDCC",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}finally{if(acquired)mutex.ReleaseMutex();}
        }
    }
}
