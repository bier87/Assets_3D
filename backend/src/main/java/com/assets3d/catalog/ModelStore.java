package com.assets3d.catalog;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/catalog/models/{id}/glb")
public class ModelStore {
    private final Path root;
    private final JdbcTemplate db;
    private final ObjectMapper mapper;
    public ModelStore(JdbcTemplate db, ObjectMapper mapper, @Value("${assets.model-dir}") String dir) {
        this.db=db;
        this.mapper=mapper;
        root=Path.of(dir).toAbsolutePath();
    }

    String key(String id, boolean lock) {
        var keys=db.query("SELECT FILE_KEY FROM MODEL_3D WHERE ENTRY_ID=?"+(lock?" FOR UPDATE":""),
                (r,n)->r.getString(1),id);
        if(keys.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return keys.get(0);
    }

    private Path path(String key) {
        if(key==null || !key.matches("[0-9a-f-]{36}\\.glb")) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return root.resolve(key);
    }

    private void cleanup(String key, int status) {
        if(key==null)return;
        Path file=path(key);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
            @Override public void afterCompletion(int result) {
                if(result==status)try{ Files.deleteIfExists(file); }
                catch(IOException ex){ System.getLogger("ModelStore").log(System.Logger.Level.WARNING,"GLB cleanup failed",ex); }
            }
        });
    }
    void retire(String key){ cleanup(key,TransactionSynchronization.STATUS_COMMITTED); }

    private static void require(boolean ok){
        if(!ok)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid embedded GLB 2.0 or scale");
    }
    private void validate(byte[] data){
        var b=ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        require(data.length>=32 && b.getInt()==0x46546c67 && b.getInt()==2 && b.getInt()==data.length);
        int length=b.getInt();
        require(length>0 && length%4==0 && length<=b.remaining()-12 && b.getInt()==0x4e4f534a);
        byte[] json=new byte[length];
        b.get(json);
        int bin=b.getInt();
        require(bin>0 && bin%4==0 && b.getInt()==0x004e4942 && bin==b.remaining());
        try{
            var doc=mapper.readTree(json);
            require("2.0".equals(doc.path("asset").path("version").asString("")));
            require(doc.path("meshes").isArray() && doc.path("meshes").size()>0);
            var buffers=doc.path("buffers");
            require(buffers.size()==1 && !buffers.path(0).has("uri"));
            int used=buffers.path(0).path("byteLength").asInt(-1);
            require(used>0 && used<=bin && bin-used<=3);
            for(var image:doc.path("images"))require(!image.has("uri") && image.has("bufferView"));
        }catch(tools.jackson.core.JacksonException e){ require(false); }
    }

    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional(rollbackFor=IOException.class)
    public void upload(@PathVariable String id, @RequestParam BigDecimal scale,
                       @RequestParam(required=false) MultipartFile file) throws IOException {
        require(scale.compareTo(new BigDecimal("0.000001"))>=0 && scale.compareTo(new BigDecimal("10000"))<=0
             && scale.stripTrailingZeros().scale()<=6);
        if(file==null){
            require(key(id,true)!=null);
            db.update("UPDATE MODEL_3D SET MODEL_SCALE=? WHERE ENTRY_ID=?",scale,id);
            return;
        }
        String name=Objects.toString(file.getOriginalFilename(),"").replace('\\','/');
        name=name.substring(name.lastIndexOf('/')+1);
        require(name.length()<=255 && name.toLowerCase(Locale.ROOT).endsWith(".glb"));
        byte[] data=file.getBytes();
        validate(data);
        String old=key(id,true), next=UUID.randomUUID()+".glb";
        Files.createDirectories(root);
        cleanup(next,TransactionSynchronization.STATUS_ROLLED_BACK);
        Files.write(path(next),data,StandardOpenOption.CREATE_NEW);
        db.update("UPDATE MODEL_3D SET FILE_KEY=?, FILE_NAME=?, FILE_BYTES=?, MODEL_SCALE=? WHERE ENTRY_ID=?",
                next,name,data.length,scale,id);
        retire(old);
    }

    @GetMapping
    public ResponseEntity<FileSystemResource> read(@PathVariable String id){
        var resource=new FileSystemResource(path(key(id,false)));
        if(!resource.isReadable())throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType("model/gltf-binary"))
                .header("X-Content-Type-Options","nosniff").body(resource);
    }
}
